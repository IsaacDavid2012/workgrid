import { count } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { users } from "@/db/schema";
import { apiError, apiOk, getClientIp, verifyCsrfOrigin } from "@/lib/http";
import { newId } from "@/lib/id";
import { rateLimiter } from "@/lib/rate-limit";
import { writeAuditLog } from "@/modules/auth/audit";
import { hashPassword, validatePasswordStrength } from "@/modules/auth/password";
import { createSession, setSessionCookie } from "@/modules/auth/session";
import { updateBranding } from "@/modules/branding/service";

export const dynamic = "force-dynamic";

const SetupSchema = z.object({
  email: z.string().email().max(254),
  displayName: z.string().min(1).max(80),
  password: z.string().min(10).max(128),
  timeZone: z.string().min(1).max(64).optional().default("UTC"),
  branding: z
    .object({
      appName: z.string().min(1).max(64).optional(),
      tagline: z.string().max(160).optional(),
      accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    })
    .optional(),
});

export async function POST(req: Request) {
  const csrf = verifyCsrfOrigin(req);
  if (!csrf.ok) {
    return apiError(403, "CSRF_FAILED", csrf.reason || "CSRF validation failed");
  }

  const ip = getClientIp(req);
  const rl = rateLimiter.check(`setup:${ip}`, 10, 60_000);
  if (!rl.allowed) {
    return apiError(429, "RATE_LIMITED", "Too many setup attempts", undefined, {
      "Retry-After": String(rl.retryAfterSec),
    });
  }

  const db = getDb();
  const existing = db.select({ total: count() }).from(users).get();
  if ((existing?.total ?? 0) > 0) {
    return apiError(409, "CONFLICT", "Setup has already been completed");
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = SetupSchema.safeParse(body);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      fields[issue.path.join(".") || "body"] = issue.message;
    }
    return apiError(400, "VALIDATION_ERROR", "Invalid setup input", fields);
  }

  const { email, displayName, password, timeZone, branding } = parsed.data;
  const pwCheck = validatePasswordStrength(password);
  if (!pwCheck.ok) {
    return apiError(400, "VALIDATION_ERROR", pwCheck.reason || "Weak password", {
      password: pwCheck.reason || "Weak password",
    });
  }

  let updatedBranding;
  try {
    updatedBranding = branding ? updateBranding(branding) : updateBranding({});
  } catch (err) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      err instanceof Error ? err.message : "Invalid branding settings",
    );
  }

  const now = Date.now();
  const userId = newId("usr");
  const passwordHash = await hashPassword(password);

  // Re-check inside insert to prevent race condition
  const doubleCheck = db.select({ total: count() }).from(users).get();
  if ((doubleCheck?.total ?? 0) > 0) {
    return apiError(409, "CONFLICT", "Setup has already been completed");
  }

  db.insert(users)
    .values({
      id: userId,
      email: email.toLowerCase().trim(),
      displayName: displayName.trim(),
      passwordHash,
      role: "admin",
      timeZone,
      locale: "en",
      avatarKey: null,
      totpSecretEnc: null,
      totpEnabled: false,
      recoveryCodesHash: null,
      disabled: false,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  const userAgent = req.headers.get("user-agent") || "";
  const { rawToken } = createSession(userId, ip, userAgent);

  writeAuditLog({
    userId,
    actorType: "user",
    action: "setup.completed",
    targetType: "user",
    targetId: userId,
    ip,
    metadata: { email: email.toLowerCase().trim(), appName: updatedBranding.appName },
  });

  const res = apiOk(
    {
      user: {
        id: userId,
        email: email.toLowerCase().trim(),
        displayName: displayName.trim(),
        role: "admin",
        timeZone,
        totpEnabled: false,
      },
      branding: updatedBranding,
    },
    201,
  );
  setSessionCookie(res, rawToken);
  return res;
}
