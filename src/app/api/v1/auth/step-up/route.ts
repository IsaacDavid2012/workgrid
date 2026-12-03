import { z } from "zod";
import { apiError, apiOk } from "@/lib/http";
import { rateLimiter } from "@/lib/rate-limit";
import { writeAuditLog } from "@/modules/auth/audit";
import { authenticateRequest } from "@/modules/auth/guard";
import { verifyPassword } from "@/modules/auth/password";
import { markSessionStepUpVerified } from "@/modules/auth/session";

export const dynamic = "force-dynamic";

const StepUpSchema = z.object({
  password: z.string().min(1).max(128),
});

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { allowApiKey: false });
  if (!auth.ok) return auth.response;

  const rl = rateLimiter.check(`stepup:${auth.ctx.user.id}`, 10, 60_000);
  if (!rl.allowed) {
    return apiError(429, "RATE_LIMITED", "Too many verification attempts", undefined, {
      "Retry-After": String(rl.retryAfterSec),
    });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = StepUpSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", "Password is required");
  }

  const valid = await verifyPassword(auth.ctx.user.passwordHash, parsed.data.password);
  if (!valid) {
    rateLimiter.recordAuthFailure(`stepup:${auth.ctx.user.id}`);
    writeAuditLog({
      userId: auth.ctx.user.id,
      actorType: "user",
      action: "auth.step_up_failed",
      ip: auth.ctx.ip,
    });
    return apiError(401, "UNAUTHORIZED", "Incorrect password");
  }

  rateLimiter.resetAuthFailures(`stepup:${auth.ctx.user.id}`);
  markSessionStepUpVerified(auth.ctx.session!.id);
  writeAuditLog({
    userId: auth.ctx.user.id,
    actorType: "user",
    action: "auth.step_up_verified",
    ip: auth.ctx.ip,
  });

  return apiOk({ verified: true, validForSeconds: 300 });
}
