import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { apiKeys } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { createApiKey, VALID_API_SCOPES, type ApiScope } from "@/modules/auth/api-keys";
import { writeAuditLog } from "@/modules/auth/audit";
import { authenticateRequest } from "@/modules/auth/guard";
import { isSessionStepUpFresh } from "@/modules/auth/session";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { allowApiKey: false });
  if (!auth.ok) return auth.response;

  const db = getDb();
  const rows = db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      keyPrefix: apiKeys.keyPrefix,
      scopesJson: apiKeys.scopesJson,
      mailboxIdsJson: apiKeys.mailboxIdsJson,
      lastUsedAt: apiKeys.lastUsedAt,
      expiresAt: apiKeys.expiresAt,
      revokedAt: apiKeys.revokedAt,
      createdAt: apiKeys.createdAt,
    })
    .from(apiKeys)
    .where(eq(apiKeys.userId, auth.ctx.user.id))
    .orderBy(desc(apiKeys.createdAt))
    .all();

  return apiOk({
    items: rows.map((r) => ({
      id: r.id,
      name: r.name,
      keyPrefix: r.keyPrefix,
      scopes: JSON.parse(r.scopesJson) as ApiScope[],
      mailboxIds: r.mailboxIdsJson ? (JSON.parse(r.mailboxIdsJson) as string[]) : null,
      lastUsedAt: r.lastUsedAt,
      expiresAt: r.expiresAt,
      revokedAt: r.revokedAt,
      createdAt: r.createdAt,
    })),
  });
}

const CreateKeySchema = z.object({
  name: z.string().min(1).max(80),
  scopes: z.array(z.enum(VALID_API_SCOPES)).min(1),
  mailboxIds: z.array(z.string()).optional().nullable(),
  expiresInDays: z.number().int().min(1).max(3650).optional().nullable(),
});

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { allowApiKey: false });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = CreateKeySchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", "Invalid API key parameters");
  }

  const wantsAdmin = parsed.data.scopes.includes("admin");
  if (wantsAdmin) {
    if (auth.ctx.user.role !== "admin") {
      return apiError(403, "FORBIDDEN", "Only administrators can create admin-scoped API keys");
    }
    if (!auth.ctx.session || !isSessionStepUpFresh(auth.ctx.session)) {
      return apiError(
        403,
        "STEP_UP_REQUIRED",
        "Creating an admin API key requires recent password verification",
      );
    }
  }

  const expiresAt = parsed.data.expiresInDays
    ? Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000
    : null;

  const { row, rawKey } = createApiKey({
    userId: auth.ctx.user.id,
    name: parsed.data.name,
    scopes: parsed.data.scopes,
    mailboxIds: parsed.data.mailboxIds ?? null,
    expiresAt,
  });

  writeAuditLog({
    userId: auth.ctx.user.id,
    actorType: "user",
    action: "api_key.created",
    targetType: "api_key",
    targetId: row.id,
    ip: auth.ctx.ip,
    metadata: { name: row.name, scopes: parsed.data.scopes },
  });

  return apiOk(
    {
      apiKey: {
        id: row.id,
        name: row.name,
        keyPrefix: row.keyPrefix,
        scopes: parsed.data.scopes,
        expiresAt: row.expiresAt,
        createdAt: row.createdAt,
      },
      secretKey: rawKey, // Shown once!
    },
    201,
  );
}
