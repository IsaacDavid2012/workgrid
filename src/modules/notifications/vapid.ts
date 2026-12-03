import * as webpushMod from "web-push";
const webpush =
  (webpushMod as unknown as { default?: typeof webpushMod }).default ?? webpushMod;
import { eq } from "drizzle-orm";
import { getDb } from "../../db/index";
import { systemKv } from "../../db/schema";
import { getConfig } from "../../lib/config";
import { decryptSecret, encryptSecret } from "../../lib/crypto";

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  subject: string;
}

const VAPID_KV_KEY = "vapid_keys";
let cachedVapid: VapidKeys | null = null;

export function ensureVapidKeys(): VapidKeys {
  if (cachedVapid) return cachedVapid;

  const subject = `mailto:admin@${getConfig().rpId || "localhost"}`;

  // Allow explicit env override if supplied
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    cachedVapid = {
      publicKey: process.env.VAPID_PUBLIC_KEY.trim(),
      privateKey: process.env.VAPID_PRIVATE_KEY.trim(),
      subject: process.env.VAPID_SUBJECT?.trim() || subject,
    };
    webpush.setVapidDetails(cachedVapid.subject, cachedVapid.publicKey, cachedVapid.privateKey);
    return cachedVapid;
  }

  const db = getDb();
  const existing = db.select().from(systemKv).where(eq(systemKv.key, VAPID_KV_KEY)).get();
  if (existing) {
    try {
      const parsed = JSON.parse(decryptSecret(existing.valueEnc)) as {
        publicKey: string;
        privateKey: string;
      };
      cachedVapid = { ...parsed, subject };
      webpush.setVapidDetails(cachedVapid.subject, cachedVapid.publicKey, cachedVapid.privateKey);
      return cachedVapid;
    } catch {
      console.warn("[workgrid] Stored VAPID keys could not be decrypted with current ENCRYPTION_KEY; regenerating.");
    }
  }

  // Auto-generate and persist encrypted VAPID keypair on first boot (or after key rotation)
  const generated = webpush.generateVAPIDKeys();
  const payload = JSON.stringify({
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
  });

  const valueEnc = encryptSecret(payload);
  db.insert(systemKv)
    .values({
      key: VAPID_KV_KEY,
      valueEnc,
      updatedAt: Date.now(),
    })
    .onConflictDoUpdate({
      target: systemKv.key,
      set: { valueEnc, updatedAt: Date.now() },
    })
    .run();

  cachedVapid = {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    subject,
  };
  webpush.setVapidDetails(cachedVapid.subject, cachedVapid.publicKey, cachedVapid.privateKey);
  return cachedVapid;
}

export function resetVapidCacheForTests(): void {
  cachedVapid = null;
}
