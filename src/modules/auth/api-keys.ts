import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "../../db/index";
import { apiKeys, users, type ApiKeyRow, type UserRow } from "../../db/schema";
import { randomToken, sha256Hex } from "../../lib/crypto";
import { newId } from "../../lib/id";

export const VALID_API_SCOPES = [
  "mail:read",
  "mail:write",
  "mail:send",
  "calendar:read",
  "calendar:write",
  "notes:read",
  "notes:write",
  "rss:read",
  "rss:write",
  "files:read",
  "files:write",
  "contacts:read",
  "contacts:write",
  "admin",
] as const;

export type ApiScope = (typeof VALID_API_SCOPES)[number];

export const API_KEY_PREFIX = "wg_";

export function createApiKey(params: {
  userId: string;
  name: string;
  scopes: ApiScope[];
  mailboxIds?: string[] | null;
  expiresAt?: number | null;
}): { row: ApiKeyRow; rawKey: string } {
  const db = getDb();
  const secretPart = randomToken(32);
  const rawKey = `${API_KEY_PREFIX}${secretPart}`;
  const keyPrefix = rawKey.slice(0, 11); // e.g. wg_a1b2c3d4
  const keyHash = sha256Hex(rawKey);
  const now = Date.now();

  const row: ApiKeyRow = {
    id: newId("key"),
    userId: params.userId,
    name: params.name.trim(),
    keyPrefix,
    keyHash,
    scopesJson: JSON.stringify(Array.from(new Set(params.scopes))),
    mailboxIdsJson: params.mailboxIds ? JSON.stringify(params.mailboxIds) : null,
    lastUsedAt: null,
    expiresAt: params.expiresAt ?? null,
    revokedAt: null,
    createdAt: now,
  };

  db.insert(apiKeys).values(row).run();
  return { row, rawKey };
}

export function findApiKeyByBearer(
  rawKey: string,
): { apiKey: ApiKeyRow; user: UserRow; scopes: ApiScope[] } | null {
  if (!rawKey.startsWith(API_KEY_PREFIX)) return null;
  const db = getDb();
  const keyHash = sha256Hex(rawKey);
  const now = Date.now();

  const row = db
    .select({ apiKey: apiKeys, user: users })
    .from(apiKeys)
    .innerJoin(users, eq(apiKeys.userId, users.id))
    .where(and(eq(apiKeys.keyHash, keyHash), isNull(apiKeys.revokedAt)))
    .get();

  if (!row || row.user.disabled) return null;
  if (row.apiKey.expiresAt && row.apiKey.expiresAt <= now) return null;

  db.update(apiKeys)
    .set({ lastUsedAt: now })
    .where(eq(apiKeys.id, row.apiKey.id))
    .run();

  const scopes = JSON.parse(row.apiKey.scopesJson) as ApiScope[];
  return { apiKey: row.apiKey, user: row.user, scopes };
}

export function revokeApiKey(userId: string, keyId: string): boolean {
  const db = getDb();
  const res = db
    .update(apiKeys)
    .set({ revokedAt: Date.now() })
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.userId, userId), isNull(apiKeys.revokedAt)))
    .run();
  return res.changes > 0;
}

export function revokeAllApiKeysForUser(userId: string): void {
  const db = getDb();
  db.update(apiKeys)
    .set({ revokedAt: Date.now() })
    .where(and(eq(apiKeys.userId, userId), isNull(apiKeys.revokedAt)))
    .run();
}
