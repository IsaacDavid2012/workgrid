import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { users } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { revokeAllApiKeysForUser } from "@/modules/auth/api-keys";
import { writeAuditLog } from "@/modules/auth/audit";
import { authenticateRequest } from "@/modules/auth/guard";
import { hashPassword, validatePasswordStrength } from "@/modules/auth/password";
import { revokeOtherSessions } from "@/modules/auth/session";

export const dynamic = "force-dynamic";

const ChangePasswordSchema = z.object({
  newPassword: z.string().min(10).max(128),
});

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { allowApiKey: false, requireStepUp: true });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = ChangePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", "New password must be at least 10 characters");
  }

  const strength = validatePasswordStrength(parsed.data.newPassword);
  if (!strength.ok) {
    return apiError(400, "VALIDATION_ERROR", strength.reason || "Weak password");
  }

  const newHash = await hashPassword(parsed.data.newPassword);
  const db = getDb();
  db.update(users)
    .set({ passwordHash: newHash, updatedAt: Date.now() })
    .where(eq(users.id, auth.ctx.user.id))
    .run();

  // Per docs/13-security.md: password change revokes all other sessions and API keys
  revokeOtherSessions(auth.ctx.user.id, auth.ctx.session!.id);
  revokeAllApiKeysForUser(auth.ctx.user.id);

  writeAuditLog({
    userId: auth.ctx.user.id,
    actorType: "user",
    action: "auth.password_changed",
    targetType: "user",
    targetId: auth.ctx.user.id,
    ip: auth.ctx.ip,
  });

  return apiOk({ ok: true, revokedOtherSessionsAndApiKeys: true });
}
