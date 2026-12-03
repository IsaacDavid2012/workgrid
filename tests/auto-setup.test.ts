import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetConfigForTests } from "@/lib/config";
import { closeDb } from "@/db/index";
import { runMigrations } from "@/db/migrate";
import { rateLimiter } from "@/lib/rate-limit";
import { ensureBrandingInitialized } from "@/modules/branding/service";
import { getEffectiveIntegrationConfig } from "@/modules/integrations/service";
import { resetVapidCacheForTests } from "@/modules/notifications/vapid";

import { POST as completeSetup } from "@/app/api/v1/setup/complete/route";
import { GET as getIntegrations, PATCH as patchIntegrations } from "@/app/api/v1/admin/integrations/route";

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
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "workgrid-autosetup-"));
  process.env.DATA_DIR = tmpDir;
  process.env.APP_URL = ORIGIN;
  process.env.ENCRYPTION_KEY = "a".repeat(64);
  delete process.env.RESEND_API_KEY;
  delete process.env.AI_API_KEY;
  delete process.env.INBOUND_WEBHOOK_SECRET;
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

describe("Auto-Setup Wizard & Encrypted Integration API Keys", () => {
  let adminCookie = "";

  it("auto-provisions domain, mailbox, booking page, webhook secret, and encrypted API keys in one call", async () => {
    const res = await completeSetup(
      makeReq("/api/v1/setup/complete", {
        method: "POST",
        body: {
          email: "founder@acme-studio.test",
          displayName: "Founder",
          password: "SuperSecurePassword123!",
          timeZone: "Asia/Singapore",
          autoProvision: true,
          branding: { appName: "AcmeGrid", accentColor: "#2563eb" },
          integrations: {
            outboundMode: "resend",
            resendApiKey: "re_live_demo_secret_12345",
            aiApiKey: "sk-demo-byok-key-999",
            aiModel: "gpt-4o-mini",
          },
        },
      }),
    );

    expect(res.status).toBe(201);
    const setCookie = res.headers.get("set-cookie");
    expect(setCookie).toBeTruthy();
    adminCookie = setCookie!.split(";")[0]!;

    const data = await res.json();
    expect(data.provisioned.domain).toBe("acme-studio.test");
    expect(data.provisioned.mailboxAddress).toBe("founder@acme-studio.test");
    expect(data.provisioned.bookingSlug).toBe("30min");
    expect(data.provisioned.inboundWebhookSecret).toMatch(/^whsec_/);
    expect(data.provisioned.vapidReady).toBe(true);
    expect(data.provisioned.starterNoteId).toBeTruthy();

    // Verify encrypted keys are immediately active via getEffectiveIntegrationConfig()
    const effective = getEffectiveIntegrationConfig();
    expect(effective.outboundMode).toBe("resend");
    expect(effective.resendApiKey).toBe("re_live_demo_secret_12345");
    expect(effective.aiApiKey).toBe("sk-demo-byok-key-999");
    expect(effective.inboundWebhookSecret).toBe(data.provisioned.inboundWebhookSecret);
  });

  it("allows admin to inspect masked status and rotate keys via /api/v1/admin/integrations", async () => {
    const getRes = await getIntegrations(
      makeReq("/api/v1/admin/integrations", { cookie: adminCookie }),
    );
    expect(getRes.status).toBe(200);
    const getData = await getRes.json();
    expect(getData.integrations.hasResendApiKey).toBe(true);
    expect(getData.integrations.hasAiApiKey).toBe(true);
    expect(getData.integrations.hasInboundWebhookSecret).toBe(true);

    const patchRes = await patchIntegrations(
      makeReq("/api/v1/admin/integrations", {
        method: "PATCH",
        cookie: adminCookie,
        body: {
          outboundMode: "smtp",
          smtpUrl: "smtps://user:pass@smtp.acme.test:465",
          regenerateInboundSecret: true,
        },
      }),
    );
    expect(patchRes.status).toBe(200);
    const patchData = await patchRes.json();
    expect(patchData.integrations.outboundMode).toBe("smtp");
    expect(patchData.integrations.hasSmtpUrl).toBe(true);
    expect(patchData.generatedInboundSecret).toMatch(/^whsec_/);
  });
});
