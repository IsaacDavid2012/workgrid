import { z } from "zod";
import { apiError, apiOk } from "@/lib/http";
import { rateLimiter } from "@/lib/rate-limit";
import { authenticateRequest } from "@/modules/auth/guard";
import { getBranding } from "@/modules/branding/service";
import { listUserMailboxes } from "@/modules/mail/access";
import { sendImmediateTestEmail } from "@/modules/mail/setup-helper";

export const dynamic = "force-dynamic";

const TestSendSchema = z.object({
  to: z.string().email().max(254),
  from: z.string().email().max(254).optional(),
});

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requireAdmin: true });
  if (!auth.ok) return auth.response;

  const rl = rateLimiter.check(`mail:test-send:${auth.ctx.user.id}`, 5, 60_000);
  if (!rl.allowed) {
    return apiError(429, "RATE_LIMITED", "Too many test emails; wait a moment.", undefined, {
      "Retry-After": String(rl.retryAfterSec),
    });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = TestSendSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", "Please enter a valid recipient email address.");
  }

  const primaryMailbox = listUserMailboxes(auth.ctx)[0];
  const fromAddr = parsed.data.from || primaryMailbox?.address || auth.ctx.user.email;
  const brand = getBranding();

  const result = await sendImmediateTestEmail({
    from: fromAddr,
    to: parsed.data.to.trim(),
    appName: brand.appName,
  });

  if (!result.ok) {
    return apiError(400, "VALIDATION_ERROR", result.error || "Test email failed");
  }

  return apiOk({
    sent: true,
    provider: result.provider,
    from: fromAddr,
    to: parsed.data.to.trim(),
    messageId: result.messageId || null,
  });
}
