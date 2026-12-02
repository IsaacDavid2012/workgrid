import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetConfigForTests } from "@/lib/config";
import { closeDb, getDb } from "@/db/index";
import { runMigrations } from "@/db/migrate";
import { contacts, messages } from "@/db/schema";
import { rateLimiter } from "@/lib/rate-limit";
import { ensureBrandingInitialized } from "@/modules/branding/service";
import { backgroundWorker } from "@/modules/jobs/worker";
import {
  computeInboundHmac,
  registerInboundMailJob,
  verifyInboundHmac,
} from "@/modules/mail/inbound";
import { resolveInboundRouting } from "@/modules/mail/routing";
import { sanitizeEmailHtml } from "@/modules/mail/sanitize";
import { searchMailboxMessages } from "@/modules/mail/search";

import { POST as completeSetup } from "@/app/api/v1/setup/complete/route";
import { POST as createDomain } from "@/app/api/v1/domains/route";
import { POST as createMailbox } from "@/app/api/v1/mailboxes/route";
import {
  PATCH as toggleAlias,
  POST as createAlias,
} from "@/app/api/v1/mailboxes/[id]/aliases/route";
import { POST as createRoutingRule } from "@/app/api/v1/routing-rules/route";
import { POST as inboundWebhook } from "@/app/api/inbound/route";
import { GET as listMessages } from "@/app/api/v1/messages/route";
import { GET as getMessage, PATCH as patchMessage } from "@/app/api/v1/messages/[id]/route";
import { GET as getThread } from "@/app/api/v1/threads/[threadId]/route";
import { DELETE as cancelSend, POST as sendMail } from "@/app/api/v1/send/route";

const ORIGIN = "http://localhost:3000";
const WEBHOOK_SECRET = "test-inbound-secret-0123456789abcdef";
let tmpDir: string;

function extractCookie(res: Response): string {
  const setCookie = res.headers.get("set-cookie");
  if (!setCookie) throw new Error("Expected Set-Cookie header");
  return setCookie.split(";")[0]!;
}

function makeReq(
  urlPath: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
  } = {},
): Request {
  const headers = new Headers({ origin: ORIGIN });
  if (options.body !== undefined) headers.set("content-type", "application/json");
  if (options.cookie) headers.set("cookie", options.cookie);
  return new Request(`${ORIGIN}${urlPath}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

function buildRawEml(opts: {
  from: string;
  to: string;
  subject: string;
  messageId: string;
  inReplyTo?: string;
  text: string;
  html?: string;
  withAttachment?: boolean;
}): Buffer {
  const boundary = "----=_WorkGridBoundary_12345";
  const lines = [
    `From: ${opts.from}`,
    `To: ${opts.to}`,
    `Subject: ${opts.subject}`,
    `Message-ID: <${opts.messageId}>`,
    ...(opts.inReplyTo ? [`In-Reply-To: <${opts.inReplyTo}>`] : []),
    `MIME-Version: 1.0`,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    `Content-Type: text/plain; charset="utf-8"`,
    "",
    opts.text,
  ];

  if (opts.html) {
    lines.push(
      `--${boundary}`,
      `Content-Type: text/html; charset="utf-8"`,
      "",
      opts.html,
    );
  }

  if (opts.withAttachment) {
    lines.push(
      `--${boundary}`,
      `Content-Type: text/plain; name="invoice.txt"`,
      `Content-Disposition: attachment; filename="invoice.txt"`,
      `Content-Transfer-Encoding: base64`,
      "",
      Buffer.from("Invoice #2026-001 Total: $500").toString("base64"),
    );
  }

  lines.push(`--${boundary}--`, "");
  return Buffer.from(lines.join("\r\n"), "utf8");
}

function makeInboundReq(fromAddr: string, toAddr: string, rawBody: Buffer, tsOffsetSec = 0): Request {
  const ts = String(Math.floor(Date.now() / 1000) + tsOffsetSec);
  const sig = computeInboundHmac(WEBHOOK_SECRET, ts, fromAddr, toAddr, rawBody);
  return new Request(`${ORIGIN}/api/inbound`, {
    method: "POST",
    headers: {
      "content-type": "message/rfc822",
      "x-workgrid-timestamp": ts,
      "x-workgrid-from": fromAddr,
      "x-workgrid-to": toAddr,
      "x-workgrid-signature": `sha256=${sig}`,
    },
    body: new Uint8Array(rawBody),
  });
}

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "workgrid-mail-test-"));
  process.env.DATA_DIR = tmpDir;
  process.env.APP_URL = ORIGIN;
  process.env.ENCRYPTION_KEY = "b".repeat(64);
  process.env.INBOUND_WEBHOOK_SECRET = WEBHOOK_SECRET;
  resetConfigForTests();
  await runMigrations();
  ensureBrandingInitialized();
  registerInboundMailJob();
  backgroundWorker.start();
});

beforeEach(() => {
  rateLimiter.clear();
});

afterAll(() => {
  backgroundWorker.stop();
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("Phase 1: Mail Core (HMAC, 3-Phase Routing, Threading, FTS5, XSS, Undo-Send)", () => {
  let adminCookie = "";
  let domainId = "";
  let mailboxId = "";
  let maskedAddress = "";
  let maskedAliasId = "";
  let firstMessageId = "";
  let firstThreadId = "";

  it("sets up admin, domain, mailbox, masked alias, and domain rules", async () => {
    const setupRes = await completeSetup(
      makeReq("/api/v1/setup/complete", {
        method: "POST",
        body: {
          email: "owner@example.test",
          displayName: "Owner",
          password: "MailTestPassword!2026",
        },
      }),
    );
    expect(setupRes.status).toBe(201);
    adminCookie = extractCookie(setupRes);

    const domRes = await createDomain(
      makeReq("/api/v1/domains", {
        method: "POST",
        cookie: adminCookie,
        body: { hostname: "acme.test", receivingMode: "relay", sendingMode: "smtp" },
      }),
    );
    expect(domRes.status).toBe(201);
    domainId = (await domRes.json()).domain.id;

    const mbxRes = await createMailbox(
      makeReq("/api/v1/mailboxes", {
        method: "POST",
        cookie: adminCookie,
        body: { domainId, localPart: "alice", displayName: "Alice" },
      }),
    );
    expect(mbxRes.status).toBe(201);
    mailboxId = (await mbxRes.json()).mailbox.id;

    // Create a masked alias
    const aliRes = await createAlias(
      makeReq(`/api/v1/mailboxes/${mailboxId}/aliases`, {
        method: "POST",
        cookie: adminCookie,
        body: { isMasked: true, label: "Shopping" },
      }),
      { params: Promise.resolve({ id: mailboxId }) },
    );
    expect(aliRes.status).toBe(201);
    const aliData = await aliRes.json();
    maskedAddress = aliData.alias.address;
    maskedAliasId = aliData.alias.id;

    // Phase 1 domain reject rule
    const blockRes = await createRoutingRule(
      makeReq("/api/v1/routing-rules", {
        method: "POST",
        cookie: adminCookie,
        body: {
          scope: "domain",
          domainId,
          name: "Block Spammer",
          priority: 10,
          matchField: "from",
          matchOperator: "contains",
          matchValue: "blocked@evil.test",
          action: "reject",
          rejectReason: "Sender blocked",
        },
      }),
    );
    expect(blockRes.status).toBe(201);

    // Phase 3 domain catch-all rule
    const catchAllRes = await createRoutingRule(
      makeReq("/api/v1/routing-rules", {
        method: "POST",
        cookie: adminCookie,
        body: {
          scope: "domain",
          domainId,
          name: "Catch-All to Alice",
          priority: 999,
          matchField: "catch_all",
          matchOperator: "wildcard",
          matchValue: "*",
          action: "store",
          targetMailboxId: mailboxId,
        },
      }),
    );
    expect(catchAllRes.status).toBe(201);
  });

  it("verifies HMAC-SHA256 signatures and rejects replays > 5 minutes old", () => {
    const body = Buffer.from("From: a@b.test\r\n\r\nhello");
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = computeInboundHmac(WEBHOOK_SECRET, ts, "a@b.test", "alice@acme.test", body);

    expect(
      verifyInboundHmac({
        timestamp: ts,
        fromAddr: "a@b.test",
        toAddr: "alice@acme.test",
        signature: sig,
        rawBody: body,
      }).ok,
    ).toBe(true);

    expect(
      verifyInboundHmac({
        timestamp: ts,
        fromAddr: "a@b.test",
        toAddr: "alice@acme.test",
        signature: "0".repeat(64),
        rawBody: body,
      }).ok,
    ).toBe(false);

    // Replay > 5 min old
    const oldTs = String(Math.floor(Date.now() / 1000) - 400);
    const oldSig = computeInboundHmac(WEBHOOK_SECRET, oldTs, "a@b.test", "alice@acme.test", body);
    expect(
      verifyInboundHmac({
        timestamp: oldTs,
        fromAddr: "a@b.test",
        toAddr: "alice@acme.test",
        signature: oldSig,
        rawBody: body,
      }).ok,
    ).toBe(false);
  });

  it("enforces 3-phase routing (block -> exact/masked -> catch-all; disabled masked rejects)", async () => {
    // Phase 1: blocked sender rejected even for exact mailbox
    const blocked = resolveInboundRouting({
      fromAddr: "blocked@evil.test",
      toAddr: "alice@acme.test",
    });
    expect(blocked.action).toBe("reject");

    // Phase 2: exact mailbox
    const exact = resolveInboundRouting({
      fromAddr: "bob@partner.test",
      toAddr: "alice@acme.test",
    });
    expect(exact.action).toBe("store");

    // Phase 2: active masked alias
    const activeMask = resolveInboundRouting({
      fromAddr: "shop@store.test",
      toAddr: maskedAddress,
    });
    expect(activeMask.action).toBe("store");

    // Disable masked alias -> MUST reject, NOT fall through to Phase 3 catch-all!
    await toggleAlias(
      makeReq(`/api/v1/mailboxes/${mailboxId}/aliases`, {
        method: "PATCH",
        cookie: adminCookie,
        body: { aliasId: maskedAliasId, enabled: false },
      }),
      { params: Promise.resolve({ id: mailboxId }) },
    );
    const disabledMask = resolveInboundRouting({
      fromAddr: "shop@store.test",
      toAddr: maskedAddress,
    });
    expect(disabledMask.action).toBe("reject");

    // Phase 3: unknown address hits catch-all
    const catchAll = resolveInboundRouting({
      fromAddr: "hello@world.test",
      toAddr: "random-anything@acme.test",
    });
    expect(catchAll.action).toBe("store");
  });

  it("ingests via POST /api/inbound, parses MIME, threads replies, and harvests contacts", async () => {
    const eml1 = buildRawEml({
      from: "Bob Partner <bob@partner.test>",
      to: "alice@acme.test",
      subject: "Quarterly Invoice #42",
      messageId: "msg-001@partner.test",
      text: "Hi Alice, please find attached the Q4 invoice for review.",
      html: `<p>Hi Alice, <img src="https://tracker.evil.test/pixel.gif" alt="pixel"><script>alert(1)</script></p>`,
      withAttachment: true,
    });

    const res1 = await inboundWebhook(makeInboundReq("bob@partner.test", "alice@acme.test", eml1));
    expect(res1.status).toBe(202);
    await backgroundWorker.tick();

    // Second email replying to msg-001 via In-Reply-To
    const eml2 = buildRawEml({
      from: "Bob Partner <bob@partner.test>",
      to: "alice@acme.test",
      subject: "Re: Quarterly Invoice #42",
      messageId: "msg-002@partner.test",
      inReplyTo: "msg-001@partner.test",
      text: "Following up on the quarterly invoice!",
    });

    const res2 = await inboundWebhook(makeInboundReq("bob@partner.test", "alice@acme.test", eml2));
    expect(res2.status).toBe(202);
    await backgroundWorker.tick();

    const listRes = listMessages(
      makeReq(`/api/v1/messages?mailboxId=${mailboxId}`, { cookie: adminCookie }),
    );
    const listData = await listRes.json();
    expect(listData.items).toHaveLength(2);
    expect(listData.items[0].threadId).toBe(listData.items[1].threadId);

    firstThreadId = listData.items[0].threadId;
    firstMessageId = listData.items[1].id;

    // Thread endpoint returns both messages in chronological order
    const thrRes = await getThread(
      makeReq(`/api/v1/threads/${firstThreadId}`, { cookie: adminCookie }),
      { params: Promise.resolve({ threadId: firstThreadId }) },
    );
    const thrData = await thrRes.json();
    expect(thrData.items).toHaveLength(2);
    expect(thrData.items[0].hasRemoteImages).toBe(true);
    expect(thrData.items[0].sanitizedHtml).not.toContain("<script");
    expect(thrData.items[0].sanitizedHtml).not.toContain("tracker.evil.test");

    // Sender auto-harvested into contacts
    const db = getDb();
    const harvested = db
      .select()
      .from(contacts)
      .where(eq(contacts.email, "bob@partner.test"))
      .get();
    expect(harvested).toBeTruthy();
    expect(harvested?.name).toBe("Bob Partner");
  });

  it("supports FTS5 search operators (from:, has:attachment, is:unread, free text)", async () => {
    // Mark first message as read
    await patchMessage(
      makeReq(`/api/v1/messages/${firstMessageId}`, {
        method: "PATCH",
        cookie: adminCookie,
        body: { isRead: true },
      }),
      { params: Promise.resolve({ id: firstMessageId }) },
    );

    const byAtt = searchMailboxMessages({
      mailboxId,
      query: "has:attachment from:bob@partner.test invoice",
    });
    expect(byAtt.items).toHaveLength(1);
    expect(byAtt.items[0]!.id).toBe(firstMessageId);

    const unreadOnly = searchMailboxMessages({
      mailboxId,
      query: "is:unread",
    });
    expect(unreadOnly.items).toHaveLength(1);
    expect(unreadOnly.items[0]!.id).not.toBe(firstMessageId);
  });

  it("strips dangerous XSS payloads and blocks remote images by default", () => {
    const payloads = [
      `<script>alert('xss')</script><p>Safe</p>`,
      `<img src="x" onerror="alert(1)">`,
      `<a href="javascript:alert(1)">Click</a>`,
      `<iframe srcdoc="<script>alert(1)</script>"></iframe>`,
      `<svg onload="alert(1)"><circle r="10"/></svg>`,
      `<form action="https://phish.test"><input type="password"></form>`,
      `<a href="https://example.com" onclick="steal()">Link</a>`,
    ];

    for (const raw of payloads) {
      const { html } = sanitizeEmailHtml(raw);
      expect(html.toLowerCase()).not.toContain("<script");
      expect(html.toLowerCase()).not.toContain("<iframe");
      expect(html.toLowerCase()).not.toContain("<svg");
      expect(html.toLowerCase()).not.toContain("<form");
      expect(html.toLowerCase()).not.toContain("onerror=");
      expect(html.toLowerCase()).not.toContain("onload=");
      expect(html.toLowerCase()).not.toContain("onclick=");
      expect(html.toLowerCase()).not.toContain("javascript:");
    }

    const withRemote = sanitizeEmailHtml(`<p>Hi</p><img src="https://cdn.example.com/pic.png" alt="Logo">`);
    expect(withRemote.hasRemoteImages).toBe(true);
    expect(withRemote.html).not.toContain("cdn.example.com");

    const allowedRemote = sanitizeEmailHtml(
      `<p>Hi</p><img src="https://cdn.example.com/pic.png" alt="Logo">`,
      { allowRemoteImages: true },
    );
    expect(allowedRemote.html).toContain("cdn.example.com/pic.png");
  });

  it("supports outbound send with undo-send cancellation back to draft", async () => {
    const sendRes = await sendMail(
      makeReq("/api/v1/send", {
        method: "POST",
        cookie: adminCookie,
        body: {
          mailboxId,
          to: "bob@partner.test",
          subject: "Draftable Outbound",
          text: "Testing undo send!",
          undoDelaySec: 20,
        },
      }),
    );
    expect(sendRes.status).toBe(202);
    const { messageId } = await sendRes.json();

    const cancelRes = await cancelSend(
      makeReq("/api/v1/send", {
        method: "DELETE",
        cookie: adminCookie,
        body: { mailboxId, messageId },
      }),
    );
    expect(cancelRes.status).toBe(200);

    const db = getDb();
    const row = db.select().from(messages).where(eq(messages.id, messageId)).get();
    expect(row?.status).toBe("draft");

    // Verify GET /api/v1/messages/:id returns the draft cleanly
    const detailRes = await getMessage(
      makeReq(`/api/v1/messages/${messageId}`, { cookie: adminCookie }),
      { params: Promise.resolve({ id: messageId }) },
    );
    expect(detailRes.status).toBe(200);
  });
});
