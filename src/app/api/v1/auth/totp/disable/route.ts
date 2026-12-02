import { apiOk } from "@/lib/http";
import { revokeAllApiKeysForUser } from "@/modules/auth/api-keys";
import { writeAuditLog } from "@/modules/auth/audit";
import { authenticateRequest } from "@/modules/auth/guard";
import { revokeOtherSessions } from "@/modules/auth/session";
import { disableTotpForUser } from "@/modules/auth/totp";

export const dynamic = "force-dynamic";

export function POST(req: Request) {
  const auth = authenticateRequest(req, { allowApiKey: false, requireStepUp: true });
  if (!auth.ok) return auth.response;

  disableTotpForUser(auth.ctx.user.id);
  revokeOtherSessions(auth.ctx.user.id, auth.ctx.session!.id);
  revokeAllApiKeysForUser(auth.ctx.user.id);

  writeAuditLog({
    userId: auth.ctx.user.id,
    actorType: "user",
    action: "auth.totp_disabled",
    targetType: "user",
    targetId: auth.ctx.user.id,
    ip: auth.ctx.ip,
  });

  return apiOk({ enabled: false });
}
