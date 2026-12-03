import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetConfigForTests } from "@/lib/config";
import { closeDb } from "@/db/index";
import { runMigrations } from "@/db/migrate";
import { rateLimiter } from "@/lib/rate-limit";
import { ensureBrandingInitialized } from "@/modules/branding/service";
import { resetVapidCacheForTests } from "@/modules/notifications/vapid";

import { POST as completeSetup } from "@/app/api/v1/setup/complete/route";
import { GET as getMailSetupCheck } from "@/app/api/v1/mail/setup-check/route";
import { POST as postTestSend } from "@/app/api/v1/mail/test-send/route";
import { POST as postCfAutoDns } from "@/app/api/v1/mail/cloudflare-auto-dns/route";

const ORIGIN = "http://localhost:3000";
let tmpDir: string;

function makeReq(urlPath: string, opts: { method?: string; body?: unknown; cookie?: string } = {}) {
  const headers = new Headers({ origin: ORIGIN });
  if (opts.body !== undefined) headers.set("content-type", "application/json");
  if (opts.cookie) headers.set("cookie", opts.cookie);
  return new Request(`${ORIGIN}${urlPath}`, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "workgrid-mail-setup-"));
  process.env.DATA_DIR = tmpDir;
  process.env.APP_URL = ORIGIN;
  process.env.ENCRYPTION_KEY = "b".repeat(64);
  delete process.env.RESEND_API_KEY;
  delete process.env.SMTP_URL;
  resetConfigForTests();
  resetVapidCacheForTests();
  rateLimiter.clear();
  runMigrations();
  ensureBrandingInitialized();
});

afterAll(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("Guided Mail Setup Check, Test Send & Cloudflare Auto-DNS", () => {
  let adminCookie = "";

  it("reports provisioned domain, mailbox, inbound webhook URL, and missing outbound key accurately", async () => {
    const setupRes = await completeSetup(
      makeReq("/api/v1/setup/complete", {
        method: "POST",
        body: {
          email: "owner@example-mail.test",
          displayName: "Owner",
          password: "SuperSecurePassword123!",
          autoProvision: true,
        },
      }),
    );
    expect(setupRes.status).toBe(201);
    adminCookie = setupRes.headers.get("set-cookie")!.split(";")[0]!;

    const checkRes = await getMailSetupCheck(
      makeReq("/api/v1/mail/setup-check", { cookie: adminCookie }),
    );
    expect(checkRes.status).toBe(200);
    const data = await checkRes.json();
    expect(data.domain.hostname).toBe("example-mail.test");
    expect(data.mailboxAddress).toBe("owner@example-mail.test");
    expect(data.hasOutboundKey).toBe(false);
    expect(data.inbound.webhookUrl).toBe(`${ORIGIN}/api/inbound`);
    expect(data.inbound.hasSecret).toBe(true);
  });

  it("returns clear validation errors for test-send when unconfigured and cloudflare-auto-dns with empty records", async () => {
    const sendRes = await postTestSend(
      makeReq("/api/v1/mail/test-send", {
        method: "POST",
        cookie: adminCookie,
        body: { to: "recipient@example.com" },
      }),
    );
    expect(sendRes.status).toBe(400);
    const sendData = await sendRes.json();
    expect(sendData.error.message).toMatch(/No outbound mail provider/i);

    const cfRes = await postCfAutoDns(
      makeReq("/api/v1/mail/cloudflare-auto-dns", {
        method: "POST",
        cookie: adminCookie,
        body: { apiToken: "short", records: [] },
      }),
    );
    expect(cfRes.status).toBe(400);
  });
});
