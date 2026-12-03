import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db/index";
import { driveItems } from "@/db/schema";
import { apiError } from "@/lib/http";
import { blobStorage } from "@/lib/storage";
import { authenticateRequest } from "@/modules/auth/guard";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "files:read" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const item = db
    .select()
    .from(driveItems)
    .where(and(eq(driveItems.id, id), eq(driveItems.userId, auth.ctx.user.id)))
    .get();
  if (!item || item.kind !== "file" || !item.blobKey) {
    return apiError(404, "NOT_FOUND", "File not found");
  }

  const data = await blobStorage.get(item.blobKey);
  if (!data) return apiError(404, "NOT_FOUND", "File blob missing");

  const SAFE_INLINE_TYPES = new Set([
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
    "application/pdf",
    "text/plain",
  ]);
  const rawType = (item.contentType || "application/octet-stream").split(";")[0]!.trim().toLowerCase();
  const forceDownload =
    new URL(req.url).searchParams.get("download") === "1" || !SAFE_INLINE_TYPES.has(rawType);
  const safeName = item.name.replace(/["\r\n\\]/g, "_");

  const headers: Record<string, string> = {
    "Content-Type": forceDownload ? "application/octet-stream" : rawType,
    "Content-Disposition": `${forceDownload ? "attachment" : "inline"}; filename="${safeName}"`,
    "X-Content-Type-Options": "nosniff",
  };
  if (!forceDownload) {
    headers["Content-Security-Policy"] = "sandbox";
  }

  return new NextResponse(new Uint8Array(data), {
    status: 200,
    headers,
  });
}
