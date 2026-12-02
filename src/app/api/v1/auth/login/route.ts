import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { users } from "@/db/schema";
import { apiError, apiOk, getClientIp, verifyCsrfOrigin } from "@/lib/http";
import { rateLimiter } from "@/lib/rate-limit";
import { writeAuditLog } from "@/modules/auth/audit";
import { verifyPassword } from "@/modules/auth/password";
import { createSession, setSessionCookie } from "@/modules/auth/session";
import { verifyUserTotpOrRecoveryCode } from "@/modules/auth/totp";

export const dynamic = "force-dynamic";

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(128),
  totpCode: z.string().max(32).optional(),
});

export async function POST(req: Request) {
  const csrf = verifyCsrfOrigin(req);
  if (!csrf.ok) {
    return apiError(403, "CSRF_FAILED", csrf.reason || "CSRF validation failed");
  }

  const ip = getClientIp(req);
  const ipLimit = rateLimiter.check(`login:ip:${ip}`, 10, 60_000);
  if (!ipLimit.allowed) {
    return apiError(429, "RATE_LIMITED", "Too many login attempts. Please wait.", undefined, {
      "Retry-After": String(ipLimit.retryAfterSec),
    });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", "Valid email and password are required");
  }

  const email = parsed.data.email.toLowerCase().trim();
  const acctKey = `login:acct:${email}`;
  const acctLimit = rateLimiter.check(acctKey, 10, 60_000);
  if (!acctLimit.allowed) {
    return apiError(429, "RATE_LIMITED", "Account temporarily locked due to failed attempts", undefined, {
      "Retry-After": String(acctLimit.retryAfterSec),
    });
  }

  const db = getDb();
  const user = db.select().from(users).where(eq(users.email, email)).get();

  const validPw = user && !user.disabled ? await verifyPassword(user.passwordHash, parsed.data.password) : false;
  if (!user || user.disabled || !validPw) {
    rateLimiter.recordAuthFailure(`login:ip:${ip}`);
    rateLimiter.recordAuthFailure(acctKey);
    writeAuditLog({
      userId: user?.id ?? null,
      actorType: "anonymous",
      action: "auth.login_failed",
      targetType: "user",
      targetId: user?.id ?? null,
      ip,
      metadata: { email },
    });
    return apiError(401, "UNAUTHORIZED", "Invalid email or password");
  }

  if (user.totpEnabled) {
    const code = parsed.data.totpCode?.trim();
    if (!code) {
      return apiError(401, "TOTP_REQUIRED", "Two-factor authentication code required");
    }
    if (!verifyUserTotpOrRecoveryCode(user, code)) {
      rateLimiter.recordAuthFailure(acctKey);
      writeAuditLog({
        userId: user.id,
        actorType: "user",
        action: "auth.totp_failed",
        targetType: "user",
        targetId: user.id,
        ip,
      });
      return apiError(401, "UNAUTHORIZED", "Invalid two-factor authentication code");
    }
  }

  rateLimiter.resetAuthFailures(`login:ip:${ip}`);
  rateLimiter.resetAuthFailures(acctKey);

  const userAgent = req.headers.get("user-agent") || "";
  const { rawToken } = createSession(user.id, ip, userAgent);

  writeAuditLog({
    userId: user.id,
    actorType: "user",
    action: "auth.login",
    targetType: "user",
    targetId: user.id,
    ip,
    metadata: { totpUsed: user.totpEnabled },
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
}
