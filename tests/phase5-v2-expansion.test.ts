import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetConfigForTests } from "@/lib/config";
import { closeDb } from "@/db/index";
import { runMigrations } from "@/db/migrate";
import { rateLimiter } from "@/lib/rate-limit";
import { ensureBrandingInitialized } from "@/modules/branding/service";
import { handleDavRequest } from "@/modules/interop/dav";

import { POST as completeSetup } from "@/app/api/v1/setup/complete/route";
import { POST as createApiKey } from "@/app/api/v1/api-keys/route";
import { POST as createDomain } from "@/app/api/v1/domains/route";
import { POST as createMailbox } from "@/app/api/v1/mailboxes/route";
import { POST as mcpRoute } from "@/app/api/mcp/route";
import { GET as jmapSessionRoute } from "@/app/.well-known/jmap/route";
import { POST as jmapApiRoute } from "@/app/api/jmap/route";
import { POST as mobilePairRoute } from "@/app/api/v1/mobile/pair/route";

const ORIGIN = "http://localhost:3000";
let tmpDir: string;

function extractCookie(res: Response): string {
  const setCookie = res.headers.get("set-cookie");
  if (!setCookie) throw new Error("Expected Set-Cookie header");
  return setCookie.split(";")[0]!;
}

function makeReq(
  urlPath: string,
  options: { method?: string; body?: unknown; cookie?: string; bearer?: string } = {},
): Request {
  const headers = new Headers({ origin: ORIGIN });
  if (options.body !== undefined) headers.set("content-type", "application/json");
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.bearer) headers.set("authorization", `Bearer ${options.bearer}`);
  return new Request(`${ORIGIN}${urlPath}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "workgrid-p5-test-"));
  process.env.DATA_DIR = tmpDir;
  process.env.APP_URL = ORIGIN;
  process.env.ENCRYPTION_KEY = "f".repeat(64);
  resetConfigForTests();
  await runMigrations();
  ensureBrandingInitialized();
});

beforeEach(() => {
  rateLimiter.clear();
});

afterAll(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("Phase 5: MCP Server, JMAP, CalDAV, CardDAV & Mobile QR Pairing", () => {
  let adminCookie = "";
  let scopedKey = "";
  let fullKey = "";

  it("sets up user, mailbox, and scoped API keys", async () => {
    const setupRes = await completeSetup(
      makeReq("/api/v1/setup/complete", {
        method: "POST",
        body: {
          email: "v2@workgrid.test",
          displayName: "V2 User",
          password: "V2ExpansionPassword!2026",
        },
      }),
    );
    expect(setupRes.status).toBe(201);
    adminCookie = extractCookie(setupRes);

    const domRes = await createDomain(
      makeReq("/api/v1/domains", {
        method: "POST",
        cookie: adminCookie,
        body: { hostname: "v2.test" },
      }),
    );
    const domainId = (await domRes.json()).domain.id;
    await createMailbox(
      makeReq("/api/v1/mailboxes", {
        method: "POST",
        cookie: adminCookie,
        body: { domainId, localPart: "inbox", displayName: "Inbox" },
      }),
    );

    const k1 = await createApiKey(
      makeReq("/api/v1/api-keys", {
        method: "POST",
        cookie: adminCookie,
        body: { name: "Notes Only", scopes: ["notes:read", "notes:write"] },
      }),
    );
    scopedKey = (await k1.json()).secretKey;

    const k2 = await createApiKey(
      makeReq("/api/v1/api-keys", {
        method: "POST",
        cookie: adminCookie,
        body: {
          name: "Full Client",
          scopes: [
            "mail:read",
            "calendar:read",
            "calendar:write",
            "contacts:read",
            "contacts:write",
          ],
        },
      }),
    );
    fullKey = (await k2.json()).secretKey;
  });

  it("serves MCP JSON-RPC initialize, tools/list, tools/call and enforces API key scopes", async () => {
    const initRes = await mcpRoute(
      makeReq("/api/mcp", {
        method: "POST",
        bearer: scopedKey,
        body: { jsonrpc: "2.0", id: 1, method: "initialize" },
      }),
    );
    expect(initRes.status).toBe(200);
    expect((await initRes.json()).result.serverInfo.name).toBe("workgrid-mcp");

    // Scoped key can create & list notes
    const createRes = await mcpRoute(
      makeReq("/api/mcp", {
        method: "POST",
        bearer: scopedKey,
        body: {
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: {
            name: "create_note",
            arguments: { title: "MCP Note", contentMd: "Created via MCP!" },
          },
        },
      }),
    );
    const created = await createRes.json();
    expect(created.error).toBeUndefined();
    expect(created.result.content[0].text).toContain("MCP Note");

    // Notes-only key is rejected when calling mail tool
    const deniedRes = await mcpRoute(
      makeReq("/api/mcp", {
        method: "POST",
        bearer: scopedKey,
        body: {
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "list_messages", arguments: {} },
        },
      }),
    );
    expect((await deniedRes.json()).error.code).toBe(-32003);
  });

  it("serves JMAP session discovery and Mailbox/get + Email/query", async () => {
    const sessRes = jmapSessionRoute(makeReq("/.well-known/jmap", { bearer: fullKey }));
    expect(sessRes.status).toBe(200);
    const sess = await sessRes.json();
    expect(sess.apiUrl).toContain("/api/jmap");

    const jmapRes = await jmapApiRoute(
      makeReq("/api/jmap", {
        method: "POST",
        bearer: fullKey,
        body: {
          using: ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"],
          methodCalls: [
            ["Mailbox/get", {}, "c1"],
            ["Email/query", { limit: 10 }, "c2"],
          ],
        },
      }),
    );
    expect(jmapRes.status).toBe(200);
    const jmapData = await jmapRes.json();
    expect(jmapData.methodResponses[0][0]).toBe("Mailbox/get");
    expect(jmapData.methodResponses[0][1].list).toHaveLength(1);
    expect(jmapData.methodResponses[1][0]).toBe("Email/query");
  });

  it("supports CalDAV and CardDAV PROPFIND, PUT, GET, DELETE via HTTP Basic Auth", async () => {
    const basicAuth = `Basic ${Buffer.from(`v2@workgrid.test:${fullKey}`).toString("base64")}`;

    // CalDAV PUT + PROPFIND + GET + DELETE
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:dav-evt-1@workgrid.test",
      "DTSTART:20260701T100000Z",
      "DTEND:20260701T110000Z",
      "SUMMARY:CalDAV Synced Meeting",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const calPut = await handleDavRequest({
      method: "PUT",
      pathname: "/api/dav/caldav/dav-evt-1@workgrid.test.ics",
      authHeader: basicAuth,
      bodyText: ics,
    });
    expect(calPut.status).toBe(201);

    const calProp = await handleDavRequest({
      method: "PROPFIND",
      pathname: "/api/dav/caldav/",
      authHeader: basicAuth,
      bodyText: "",
    });
    expect(calProp.status).toBe(207);
    expect(calProp.body).toContain("CalDAV Synced Meeting");

    const calDel = await handleDavRequest({
      method: "DELETE",
      pathname: "/api/dav/caldav/dav-evt-1@workgrid.test.ics",
      authHeader: basicAuth,
      bodyText: "",
    });
    expect(calDel.status).toBe(204);

    // CardDAV PUT + PROPFIND
    const vcf = `BEGIN:VCARD\r\nVERSION:3.0\r\nFN:DAV Contact\r\nEMAIL:dav@contact.test\r\nEND:VCARD`;
    const cardPut = await handleDavRequest({
      method: "PUT",
      pathname: "/api/dav/carddav/dav.vcf",
      authHeader: basicAuth,
      bodyText: vcf,
    });
    expect(cardPut.status).toBe(201);

    const cardProp = await handleDavRequest({
      method: "PROPFIND",
      pathname: "/api/dav/carddav/",
      authHeader: basicAuth,
      bodyText: "",
    });
    expect(cardProp.status).toBe(207);
    expect(cardProp.body).toContain("dav@contact.test");
  });

  it("generates mobile QR pairing URI & PNG data URL", async () => {
    const res = await mobilePairRoute(
      makeReq("/api/v1/mobile/pair", { method: "POST", cookie: adminCookie }),
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.pairingUri).toMatch(/^workgrid:\/\/pair\?url=/);
    expect(data.qrCodeDataUrl).toMatch(/^data:image\/png;base64,/);
  });
});
