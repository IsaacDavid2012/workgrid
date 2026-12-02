import { z } from "zod";
import { apiError, apiOk } from "@/lib/http";
import { revokeAllApiKeysForUser } from "@/modules/auth/api-keys";
import { writeAuditLog } from "@/modules/auth/audit";
import { authenticateRequest } from "@/modules/auth/guard";
import { revokeOtherSessions } from "@/modules/auth/session";
import { enableTotpForUser } from "@/modules/auth/totp";

export const dynamic = "force-dynamic";

const VerifySchema = z.object({
  code: z.string().min(6).max(12),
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

  const parsed = VerifySchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", "6-digit authenticator code is required");
  }

  const result = enableTotpForUser(auth.ctx.user, parsed.data.code);
  if (!result.ok) {
    return apiError(400, "VALIDATION_ERROR", result.reason);
  }

  // 2FA change revokes other sessions and API keys
  revokeOtherSessions(auth.ctx.user.id, auth.ctx.session!.id);
  revokeAllApiKeysForUser(auth.ctx.user.id);

  writeAuditLog({
    userId: auth.ctx.user.id,
    actorType: "user",
    action: "auth.totp_enabled",
    targetType: "user",
    targetId: auth.ctx.user.id,
    ip: auth.ctx.ip,
  });

  return apiOk({ enabled: true, recoveryCodes: result.recoveryCodes });
}
