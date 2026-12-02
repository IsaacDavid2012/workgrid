import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { apiError, apiOk, getClientIp, verifyCsrfOrigin } from "@/lib/http";
import { rateLimiter } from "@/lib/rate-limit";
import { writeAuditLog } from "@/modules/auth/audit";
import { verifyPasskeyLogin } from "@/modules/auth/passkeys";
import { createSession, setSessionCookie } from "@/modules/auth/session";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const csrf = verifyCsrfOrigin(req);
  if (!csrf.ok) {
    return apiError(403, "CSRF_FAILED", csrf.reason || "CSRF validation failed");
  }

  const ip = getClientIp(req);
  const rl = rateLimiter.check(`passkey:login:${ip}`, 10, 60_000);
  if (!rl.allowed) {
    return apiError(429, "RATE_LIMITED", "Too many passkey login attempts", undefined, {
      "Retry-After": String(rl.retryAfterSec),
    });
  }

  let body: { challengeId?: string; response?: AuthenticationResponseJSON };
  try {
    body = (await req.json()) as {
      challengeId?: string;
      response?: AuthenticationResponseJSON;
    };
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  if (!body.challengeId || !body.response) {
    return apiError(400, "VALIDATION_ERROR", "Missing challengeId or WebAuthn response");
  }

  try {
    const user = await verifyPasskeyLogin(body.challengeId, body.response);
    const userAgent = req.headers.get("user-agent") || "";
    const { rawToken } = createSession(user.id, ip, userAgent);

    writeAuditLog({
      userId: user.id,
      actorType: "user",
      action: "auth.passkey_login",
      targetType: "user",
      targetId: user.id,
      ip,
    });

    const res = apiOk({
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
        timeZone: user.timeZone,
        totpEnabled: user.totpEnabled,
      },
    });
    setSessionCookie(res, rawToken);
    return res;
  } catch (err) {
    rateLimiter.recordAuthFailure(`passkey:login:${ip}`);
    return apiError(
      401,
      "UNAUTHORIZED",
      err instanceof Error ? err.message : "Passkey authentication failed",
    );
  }
}
