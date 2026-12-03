import { desc } from "drizzle-orm";
import { getDb } from "@/db/index";
import { domains } from "@/db/schema";
import { getConfig } from "@/lib/config";
import { apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import {
  getEffectiveIntegrationConfig,
  getPublicIntegrationStatus,
} from "@/modules/integrations/service";
import { listUserMailboxes } from "@/modules/mail/access";
import { checkDomainDnsHealth } from "@/modules/mail/dns";
import { syncResendDomainRecords } from "@/modules/mail/setup-helper";

export const dynamic = "force-dynamic";

async function buildSetupStatus(req: Request, triggerVerify: boolean) {
  const auth = authenticateRequest(req, { requiredScope: "mail:read" });
  if (!auth.ok) return auth.response;

  const db = getDb();
  const primaryDomain = db.select().from(domains).orderBy(desc(domains.createdAt)).get();
  const userMailboxes = listUserMailboxes(auth.ctx);
  const primaryMailbox = userMailboxes[0];

  const cfg = getEffectiveIntegrationConfig();
  const publicIntegrations = getPublicIntegrationStatus();
  const appUrl = getConfig().appUrl;

  let dnsHealth = null;
  let resendSync = null;

  if (primaryDomain) {
    dnsHealth = await checkDomainDnsHealth({
      hostname: primaryDomain.hostname,
      dkimSelector: primaryDomain.dkimSelector,
      dkimPublicKey: primaryDomain.dkimPublicKey,
      receivingMode: primaryDomain.receivingMode,
    });

    if (cfg.outboundMode === "resend" && cfg.resendApiKey) {
      resendSync = await syncResendDomainRecords({
        apiKey: cfg.resendApiKey,
        hostname: primaryDomain.hostname,
        triggerVerify,
      });
    }
  }

  const hasOutboundKey =
    (cfg.outboundMode === "resend" && Boolean(cfg.resendApiKey)) ||
    (cfg.outboundMode === "smtp" && Boolean(cfg.smtpUrl)) ||
    (cfg.outboundMode === "ses" &&
      Boolean(cfg.sesRegion && cfg.sesAccessKeyId && cfg.sesSecretAccessKey));

  const resendVerified = resendSync?.status === "verified";
  const dnsAllPass =
    resendVerified ||
    Boolean(
      dnsHealth &&
        dnsHealth.checks
          .filter((c) => c.recordType === "SPF" || c.recordType === "DKIM")
          .every((c) => c.status === "pass"),
    );

  return apiOk({
    domain: primaryDomain
      ? {
          id: primaryDomain.id,
          hostname: primaryDomain.hostname,
          sendingMode: primaryDomain.sendingMode,
          receivingMode: primaryDomain.receivingMode,
        }
      : null,
    mailboxAddress: primaryMailbox?.address || null,
    outboundMode: cfg.outboundMode,
    hasOutboundKey,
    dnsVerified: dnsAllPass,
    dnsHealth,
    resend: resendSync,
    inbound: {
      webhookUrl: `${appUrl}/api/inbound`,
      hasSecret: publicIntegrations.hasInboundWebhookSecret,
      secretPreview: publicIntegrations.inboundWebhookSecretPreview,
    },
  });
}

export async function GET(req: Request) {
  return buildSetupStatus(req, false);
}

export async function POST(req: Request) {
  let triggerVerify = true;
  try {
    const body = (await req.json()) as { triggerVerify?: boolean };
    if (typeof body?.triggerVerify === "boolean") triggerVerify = body.triggerVerify;
  } catch {
    // default true
  }
  return buildSetupStatus(req, triggerVerify);
}
