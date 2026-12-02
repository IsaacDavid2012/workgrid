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
    const parsed = JSON.parse(decryptSecret(existing.valueEnc)) as {
      publicKey: string;
      privateKey: string;
    };
    cachedVapid = { ...parsed, subject };
    webpush.setVapidDetails(cachedVapid.subject, cachedVapid.publicKey, cachedVapid.privateKey);
    return cachedVapid;
  }

  // Auto-generate and persist encrypted VAPID keypair on first boot
  const generated = webpush.generateVAPIDKeys();
  const payload = JSON.stringify({
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
  });

  db.insert(systemKv)
    .values({
      key: VAPID_KV_KEY,
      valueEnc: encryptSecret(payload),
      updatedAt: Date.now(),
    })
    .onConflictDoNothing()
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
