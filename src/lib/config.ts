import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export interface AppConfig {
  appUrl: string;
  appOrigin: string;
  rpId: string;
  isHttps: boolean;
  port: number;
  hostname: string;
  dataDir: string;
  dbPath: string;
  blobsDir: string;
  backupsDir: string;
  trustProxy: boolean;
  encryptionKey: Buffer;
  brandDefaults: {
    appName: string;
    tagline: string;
    accentColor: string;
  };
  mail: {
    smtpInboundPort: number;
    smtpTlsKeyPath: string | null;
    smtpTlsCertPath: string | null;
    maxInboundBytes: number;
    inboundWebhookSecret: string | null;
    smtpUrl: string | null;
    resendApiKey: string | null;
    sesRegion: string | null;
    sesAccessKeyId: string | null;
    sesSecretAccessKey: string | null;
    hourlySendCap: number;
  };
  files: {
    mountedDir: string | null;
    mountedDirMode: "ro" | "rw";
    userQuotaBytes: number;
  };
  nodeEnv: string;
}

let cachedConfig: AppConfig | null = null;
let fallbackDevKey: Buffer | null = null;

function resolveEncryptionKey(dataDir: string): Buffer {
  const raw = process.env.ENCRYPTION_KEY?.trim();
  if (raw) {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      return Buffer.from(raw, "hex");
    }
    // Derive a 32-byte key deterministically if a non-hex passphrase was supplied
    return crypto.createHash("sha256").update(raw, "utf8").digest();
  }
  if (process.env.NODE_ENV === "production") {
    const keyFile = path.join(dataDir, ".master.key");
    if (fs.existsSync(keyFile)) {
      const saved = fs.readFileSync(keyFile, "utf8").trim();
      if (/^[0-9a-fA-F]{64}$/.test(saved)) {
        return Buffer.from(saved, "hex");
      }
    }
    fs.mkdirSync(dataDir, { recursive: true });
    const generatedHex = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(keyFile, `${generatedHex}\n`, { mode: 0o600 });
    console.log(`[workgrid] Auto-generated master encryption key at ${keyFile}`);
    return Buffer.from(generatedHex, "hex");
  }
  if (!fallbackDevKey) {
    // Stable dev/test fallback so restarts in local dev don't invalidate encrypted secrets
    fallbackDevKey = crypto
      .createHash("sha256")
      .update("workgrid-dev-only-key-do-not-use-in-prod", "utf8")
      .digest();
  }
  return fallbackDevKey;
}

export function getConfig(): AppConfig {
  if (cachedConfig) return cachedConfig;

  const appUrlRaw = (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  const parsedUrl = new URL(appUrlRaw);
  const dataDir = path.resolve(process.env.DATA_DIR || "./data");

  cachedConfig = {
    appUrl: appUrlRaw,
    appOrigin: parsedUrl.origin,
    rpId: parsedUrl.hostname,
    isHttps: parsedUrl.protocol === "https:",
    port: Number(process.env.PORT || 3000),
    hostname: process.env.HOSTNAME || "0.0.0.0",
    dataDir,
    dbPath: path.join(dataDir, "workgrid.db"),
    blobsDir: path.join(dataDir, "blobs"),
    backupsDir: path.join(dataDir, "backups"),
    trustProxy: process.env.TRUST_PROXY === "1" || process.env.TRUST_PROXY === "true",
    encryptionKey: resolveEncryptionKey(dataDir),
    brandDefaults: {
      appName: process.env.BRAND_NAME?.trim() || "WorkGrid",
      tagline: process.env.BRAND_TAGLINE?.trim() || "Your self-hosted workspace",
      accentColor: process.env.BRAND_ACCENT_COLOR?.trim() || "#2563eb",
    },
    mail: {
      smtpInboundPort: Number(process.env.SMTP_INBOUND_PORT ?? 0),
      smtpTlsKeyPath: process.env.SMTP_TLS_KEY?.trim() || null,
      smtpTlsCertPath: process.env.SMTP_TLS_CERT?.trim() || null,
      maxInboundBytes: Number(process.env.MAIL_MAX_INBOUND_BYTES ?? 36 * 1024 * 1024),
      inboundWebhookSecret: process.env.INBOUND_WEBHOOK_SECRET?.trim() || null,
      smtpUrl: process.env.SMTP_URL?.trim() || null,
      resendApiKey: process.env.RESEND_API_KEY?.trim() || null,
      sesRegion: process.env.SES_REGION?.trim() || null,
      sesAccessKeyId: process.env.SES_ACCESS_KEY_ID?.trim() || null,
      sesSecretAccessKey: process.env.SES_SECRET_ACCESS_KEY?.trim() || null,
      hourlySendCap: Number(process.env.MAIL_HOURLY_SEND_CAP ?? 100),
    },
    files: {
      mountedDir: process.env.MOUNTED_DIR?.trim() ? path.resolve(process.env.MOUNTED_DIR.trim()) : null,
      mountedDirMode: process.env.MOUNTED_DIR_MODE?.trim() === "rw" ? "rw" : "ro",
      userQuotaBytes: Number(process.env.USER_QUOTA_BYTES ?? 5 * 1024 * 1024 * 1024), // 5 GiB default
    },
    nodeEnv: process.env.NODE_ENV || "development",
  };

  return cachedConfig;
}

export function resetConfigForTests(): void {
  cachedConfig = null;
}
