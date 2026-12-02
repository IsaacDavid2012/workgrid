import { apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { isSessionStepUpFresh } from "@/modules/auth/session";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req);
  if (!auth.ok) return auth.response;

  const { user, authType, session, scopes } = auth.ctx;
  return apiOk({
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      timeZone: user.timeZone,
      locale: user.locale,
      totpEnabled: user.totpEnabled,
      createdAt: user.createdAt,
    },
    authType,
    scopes,
    stepUpFresh: session ? isSessionStepUpFresh(session) : false,
  });
}
