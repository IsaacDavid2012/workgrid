import { and, eq } from "drizzle-orm";
import { getDb } from "@/db/index";
import { driveItems } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { blobStorage } from "@/lib/storage";
import { authenticateRequest } from "@/modules/auth/guard";
import {
  getUserStorageUsage,
  listDriveItems,
  listEmailAttachmentsVirtualView,
} from "@/modules/files/drive";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "files:read" });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const view = url.searchParams.get("view");
  const usage = getUserStorageUsage(auth.ctx.user.id);

  if (view === "email-attachments") {
    return apiOk({
      usage,
      attachments: listEmailAttachmentsVirtualView(auth.ctx.user.id),
    });
  }

  const parentId = url.searchParams.get("parentId") || null;
  const query = url.searchParams.get("q") || undefined;
  const trashed = url.searchParams.get("trashed") === "true";

  const items = listDriveItems({
    userId: auth.ctx.user.id,
    parentId,
    query,
    trashed,
  }).map((r) => ({
    id: r.id,
    parentId: r.parentId,
    kind: r.kind,
    name: r.name,
    contentType: r.contentType,
    sizeBytes: r.sizeBytes,
    shareToken: r.shareToken,
    hasSharePassword: Boolean(r.sharePasswordHash),
    shareExpiresAt: r.shareExpiresAt,
    trashedAt: r.trashedAt,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }));

  return apiOk({ usage, items });
}

export async function DELETE(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "files:write" });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  const permanent = url.searchParams.get("permanent") === "true";
  if (!id) return apiError(400, "VALIDATION_ERROR", "id query param is required");

  const db = getDb();
  const item = db
    .select()
    .from(driveItems)
    .where(and(eq(driveItems.id, id), eq(driveItems.userId, auth.ctx.user.id)))
    .get();
  if (!item) return apiError(404, "NOT_FOUND", "Item not found");

  if (permanent || item.trashedAt !== null) {
    if (item.blobKey) await blobStorage.delete(item.blobKey);
    db.delete(driveItems).where(eq(driveItems.id, item.id)).run();
    return apiOk({ deleted: true, permanent: true });
  }

  db.update(driveItems)
    .set({ trashedAt: Date.now(), updatedAt: Date.now() })
    .where(eq(driveItems.id, item.id))
    .run();
  return apiOk({ trashed: true });
}
