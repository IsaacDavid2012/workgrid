import { z } from "zod";
import { apiError, apiOk } from "@/lib/http";
import { writeAuditLog } from "@/modules/auth/audit";
import { authenticateRequest } from "@/modules/auth/guard";
import { getBranding, updateBranding } from "@/modules/branding/service";

export const dynamic = "force-dynamic";

export function GET() {
  return apiOk({ branding: getBranding() });
}

const UpdateBrandingSchema = z.object({
  appName: z.string().min(1).max(64).optional(),
  tagline: z.string().max(160).optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  footerText: z.string().max(200).optional(),
  supportUrl: z.string().max(300).optional(),
});

export async function PATCH(req: Request) {
  const auth = authenticateRequest(req, { requireAdmin: true });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = UpdateBrandingSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", "Invalid branding settings");
  }

  try {
    const branding = updateBranding(parsed.data);
    writeAuditLog({
      userId: auth.ctx.user.id,
      actorType: auth.ctx.authType === "api_key" ? "api_key" : "user",
      action: "admin.branding_updated",
      targetType: "branding",
      targetId: "default",
      ip: auth.ctx.ip,
      metadata: parsed.data,
    });
    return apiOk({ branding });
  } catch (err) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      err instanceof Error ? err.message : "Failed to update branding",
    );
  }
}
