import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { passkeys } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { writeAuditLog } from "@/modules/auth/audit";
import { authenticateRequest } from "@/modules/auth/guard";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { allowApiKey: false });
  if (!auth.ok) return auth.response;

  const db = getDb();
  const rows = db
    .select({
      id: passkeys.id,
      name: passkeys.name,
      createdAt: passkeys.createdAt,
      lastUsedAt: passkeys.lastUsedAt,
    })
    .from(passkeys)
    .where(eq(passkeys.userId, auth.ctx.user.id))
    .all();

  return apiOk({ items: rows });
}

const DeleteSchema = z.object({ id: z.string().min(1) });

export async function DELETE(req: Request) {
  const auth = authenticateRequest(req, { allowApiKey: false, requireStepUp: true });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }
  const parsed = DeleteSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", "Passkey id is required");
  }

  const db = getDb();
  const res = db
    .delete(passkeys)
    .where(and(eq(passkeys.id, parsed.data.id), eq(passkeys.userId, auth.ctx.user.id)))
    .run();

  if (res.changes === 0) {
    return apiError(404, "NOT_FOUND", "Passkey not found");
  }

  writeAuditLog({
    userId: auth.ctx.user.id,
    actorType: "user",
    action: "auth.passkey_removed",
    targetType: "passkey",
    targetId: parsed.data.id,
    ip: auth.ctx.ip,
  });

  return apiOk({ deleted: true });
}
