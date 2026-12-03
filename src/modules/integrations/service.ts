import { eq } from "drizzle-orm";
import { getDb } from "../../db/index";
import { systemKv } from "../../db/schema";
import { getConfig } from "../../lib/config";
import { decryptSecret, encryptSecret, randomToken } from "../../lib/crypto";

const INTEGRATIONS_KV_KEY = "integration_secrets_v1";

export type OutboundProviderMode = "none" | "resend" | "smtp" | "ses";

export interface StoredIntegrationSecrets {
  outboundMode?: OutboundProviderMode;
  resendApiKey?: string;
  smtpUrl?: string;
  sesRegion?: string;
  sesAccessKeyId?: string;
  sesSecretAccessKey?: string;
  inboundWebhookSecret?: string;
  aiApiKey?: string;
  aiApiUrl?: string;
  aiModel?: string;
}

export interface EffectiveIntegrationConfig {
  outboundMode: OutboundProviderMode;
  resendApiKey: string;
  smtpUrl: string;
  sesRegion: string;
  sesAccessKeyId: string;
  sesSecretAccessKey: string;
  inboundWebhookSecret: string;
  aiApiKey: string;
  aiApiUrl: string;
  aiModel: string;
}

export interface PublicIntegrationStatus {
  outboundMode: OutboundProviderMode;
  hasResendApiKey: boolean;
  hasSmtpUrl: boolean;
  hasSesCredentials: boolean;
  sesRegion: string;
  hasInboundWebhookSecret: boolean;
  inboundWebhookSecretPreview: string;
  hasAiApiKey: boolean;
  aiApiUrl: string;
  aiModel: string;
}

export function readStoredIntegrationSecrets(): StoredIntegrationSecrets {
  const db = getDb();
  const row = db
    .select()
    .from(systemKv)
    .where(eq(systemKv.key, INTEGRATIONS_KV_KEY))
    .get();
  if (!row) return {};
  try {
    return JSON.parse(decryptSecret(row.valueEnc)) as StoredIntegrationSecrets;
  } catch {
    return {};
  }
}

export function saveIntegrationSecrets(
  patch: Partial<StoredIntegrationSecrets>,
): StoredIntegrationSecrets {
  const current = readStoredIntegrationSecrets();
  const next: StoredIntegrationSecrets = { ...current };

  const assignString = (
    key: Exclude<keyof StoredIntegrationSecrets, "outboundMode">,
    val: string | undefined,
  ) => {
    if (val === undefined) return;
    const trimmed = val.trim();
    if (trimmed === "") {
      delete next[key];
    } else {
      next[key] = trimmed;
    }
  };

  if (patch.outboundMode !== undefined) {
    next.outboundMode = patch.outboundMode;
  }
  assignString("resendApiKey", patch.resendApiKey);
  assignString("smtpUrl", patch.smtpUrl);
  assignString("sesRegion", patch.sesRegion);
  assignString("sesAccessKeyId", patch.sesAccessKeyId);
  assignString("sesSecretAccessKey", patch.sesSecretAccessKey);
  assignString("inboundWebhookSecret", patch.inboundWebhookSecret);
  assignString("aiApiKey", patch.aiApiKey);
  assignString("aiApiUrl", patch.aiApiUrl);
  assignString("aiModel", patch.aiModel);

  const db = getDb();
  const now = Date.now();
  const valueEnc = encryptSecret(JSON.stringify(next));

  db.insert(systemKv)
    .values({
      key: INTEGRATIONS_KV_KEY,
      valueEnc,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: systemKv.key,
      set: { valueEnc, updatedAt: now },
    })
    .run();

  return next;
}

export function ensureInboundWebhookSecret(): string {
  const effective = getEffectiveIntegrationConfig();
  if (effective.inboundWebhookSecret) return effective.inboundWebhookSecret;
  const generated = `whsec_${randomToken(24)}`;
  saveIntegrationSecrets({ inboundWebhookSecret: generated });
  return generated;
}

export function getEffectiveIntegrationConfig(): EffectiveIntegrationConfig {
  const stored = readStoredIntegrationSecrets();
  const envMail = getConfig().mail;

  const resendApiKey = stored.resendApiKey || envMail.resendApiKey || "";
  const smtpUrl = stored.smtpUrl || envMail.smtpUrl || "";
  const sesRegion = stored.sesRegion || envMail.sesRegion || "";
  const sesAccessKeyId = stored.sesAccessKeyId || envMail.sesAccessKeyId || "";
  const sesSecretAccessKey = stored.sesSecretAccessKey || envMail.sesSecretAccessKey || "";
  const inboundWebhookSecret = stored.inboundWebhookSecret || envMail.inboundWebhookSecret || "";

  const aiApiKey = stored.aiApiKey || process.env.AI_API_KEY?.trim() || "";
  const aiApiUrl =
    stored.aiApiUrl ||
    process.env.AI_API_URL?.trim() ||
    "https://api.openai.com/v1/chat/completions";
  const aiModel = stored.aiModel || process.env.AI_MODEL?.trim() || "gpt-4o-mini";

  let outboundMode: OutboundProviderMode = stored.outboundMode || "none";
  if (outboundMode === "none") {
    if (resendApiKey) outboundMode = "resend";
    else if (sesRegion && sesAccessKeyId && sesSecretAccessKey) outboundMode = "ses";
    else if (smtpUrl) outboundMode = "smtp";
  }

  return {
    outboundMode,
    resendApiKey,
    smtpUrl,
    sesRegion,
    sesAccessKeyId,
    sesSecretAccessKey,
    inboundWebhookSecret,
    aiApiKey,
    aiApiUrl,
    aiModel,
  };
}

export function getPublicIntegrationStatus(): PublicIntegrationStatus {
  const cfg = getEffectiveIntegrationConfig();
  const secret = cfg.inboundWebhookSecret;
  const preview = secret
    ? `${secret.slice(0, 8)}...${secret.slice(-4)}`
    : "";

  return {
    outboundMode: cfg.outboundMode,
    hasResendApiKey: Boolean(cfg.resendApiKey),
    hasSmtpUrl: Boolean(cfg.smtpUrl),
    hasSesCredentials: Boolean(cfg.sesRegion && cfg.sesAccessKeyId && cfg.sesSecretAccessKey),
    sesRegion: cfg.sesRegion,
    hasInboundWebhookSecret: Boolean(secret),
    inboundWebhookSecretPreview: preview,
    hasAiApiKey: Boolean(cfg.aiApiKey),
    aiApiUrl: cfg.aiApiUrl,
    aiModel: cfg.aiModel,
  };
}
