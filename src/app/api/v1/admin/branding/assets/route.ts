import { apiError, apiOk } from "@/lib/http";
import { writeAuditLog } from "@/modules/auth/audit";
import { authenticateRequest } from "@/modules/auth/guard";
import { saveBrandingAsset, type BrandingAssetKind } from "@/modules/branding/service";

export const dynamic = "force-dynamic";

const ALLOWED_KINDS = new Set<BrandingAssetKind>(["logo", "darkLogo", "icon"]);

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requireAdmin: true });
  if (!auth.ok) return auth.response;

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Expected multipart/form-data");
  }

  const kind = String(formData.get("kind") || "") as BrandingAssetKind;
  if (!ALLOWED_KINDS.has(kind)) {
    return apiError(400, "VALIDATION_ERROR", "kind must be 'logo', 'darkLogo', or 'icon'");
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return apiError(400, "VALIDATION_ERROR", "Missing image file");
  }

  if (!file.type.startsWith("image/")) {
    return apiError(400, "VALIDATION_ERROR", "Uploaded file must be an image");
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const branding = await saveBrandingAsset(kind, buffer);
    writeAuditLog({
      userId: auth.ctx.user.id,
      actorType: auth.ctx.authType === "api_key" ? "api_key" : "user",
      action: "admin.branding_asset_uploaded",
      targetType: "branding",
      targetId: kind,
      ip: auth.ctx.ip,
      metadata: { kind, sizeBytes: buffer.length },
    });
    return apiOk({ branding });
  } catch (err) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      err instanceof Error ? err.message : "Failed to process image",
    );
  }
}
