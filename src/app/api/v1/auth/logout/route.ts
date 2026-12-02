import { apiError, apiOk, getClientIp, verifyCsrfOrigin } from "@/lib/http";
import { writeAuditLog } from "@/modules/auth/audit";
import {
  clearSessionCookie,
  deleteSessionById,
  extractSessionTokenFromRequest,
  findSessionByToken,
} from "@/modules/auth/session";

export const dynamic = "force-dynamic";

export function POST(req: Request) {
  const csrf = verifyCsrfOrigin(req);
  if (!csrf.ok) {
    return apiError(403, "CSRF_FAILED", csrf.reason || "CSRF validation failed");
  }

  const rawToken = extractSessionTokenFromRequest(req);
  if (rawToken) {
    const found = findSessionByToken(rawToken);
    if (found) {
      deleteSessionById(found.session.id);
      writeAuditLog({
        userId: found.user.id,
        actorType: "user",
        action: "auth.logout",
        targetType: "session",
        targetId: found.session.id,
        ip: getClientIp(req),
      });
    }
  }

  const res = apiOk({ ok: true });
  clearSessionCookie(res);
  return res;
}
