import { apiError, apiOk, getClientIp, verifyCsrfOrigin } from "@/lib/http";
import { rateLimiter } from "@/lib/rate-limit";
import { createPasskeyLoginOptions } from "@/modules/auth/passkeys";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const csrf = verifyCsrfOrigin(req);
  if (!csrf.ok) {
    return apiError(403, "CSRF_FAILED", csrf.reason || "CSRF validation failed");
  }

  const ip = getClientIp(req);
  const rl = rateLimiter.check(`passkey:opts:${ip}`, 10, 60_000);
  if (!rl.allowed) {
    return apiError(429, "RATE_LIMITED", "Too many passkey requests", undefined, {
      "Retry-After": String(rl.retryAfterSec),
    });
  }

  let email: string | undefined;
  try {
    const body = (await req.json()) as { email?: string };
    email = body.email;
  } catch {
    // Empty body allowed for discoverable passkeys
  }

  const result = await createPasskeyLoginOptions(email);
  return apiOk(result);
}
