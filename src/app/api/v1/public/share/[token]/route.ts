import { NextResponse } from "next/server";
import { apiError, apiOk } from "@/lib/http";
import { blobStorage } from "@/lib/storage";
import { verifyDriveShareAccess } from "@/modules/files/drive";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const check = await verifyDriveShareAccess(token);

  if (!check.ok) {
    if (check.needsPassword) {
      return apiOk({ requiresPassword: true });
    }
    return apiError(check.status, check.status === 404 ? "NOT_FOUND" : "FORBIDDEN", check.reason);
  }

  return apiOk({
    requiresPassword: false,
    file: {
      name: check.item.name,
      contentType: check.item.contentType,
      sizeBytes: check.item.sizeBytes,
      shareExpiresAt: check.item.shareExpiresAt,
    },
  });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  let password: string | undefined;
  try {
    const body = (await req.json()) as { password?: string };
    password = body.password;
  } catch {
    // optional password
  }

  const check = await verifyDriveShareAccess(token, password);
  if (!check.ok) {
    return apiError(check.status, check.status === 401 ? "UNAUTHORIZED" : "NOT_FOUND", check.reason);
  }

  if (!check.item.blobKey) return apiError(404, "NOT_FOUND", "Blob missing");
  const data = await blobStorage.get(check.item.blobKey);
  if (!data) return apiError(404, "NOT_FOUND", "Blob missing");

  const safeName = check.item.name.replace(/["\r\n\\]/g, "_");
  return new NextResponse(new Uint8Array(data), {
    status: 200,
    headers: {
      "Content-Type": check.item.contentType || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${safeName}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
