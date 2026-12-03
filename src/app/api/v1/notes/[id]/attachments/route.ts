import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db/index";
import { noteAttachments, notes } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { newId } from "@/lib/id";
import { blobStorage } from "@/lib/storage";
import { authenticateRequest } from "@/modules/auth/guard";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "notes:read" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const url = new URL(req.url);
  const attId = url.searchParams.get("attId");
  if (!attId) return apiError(400, "VALIDATION_ERROR", "attId query param is required");

  const db = getDb();
  const note = db
    .select({ id: notes.id })
    .from(notes)
    .where(and(eq(notes.id, id), eq(notes.userId, auth.ctx.user.id)))
    .get();
  if (!note) return apiError(404, "NOT_FOUND", "Note not found");

  const att = db
    .select()
    .from(noteAttachments)
    .where(and(eq(noteAttachments.id, attId), eq(noteAttachments.noteId, id)))
    .get();
  if (!att) return apiError(404, "NOT_FOUND", "Attachment not found");

  const data = await blobStorage.get(att.blobKey);
  if (!data) return apiError(404, "NOT_FOUND", "Blob missing");

  const SAFE_INLINE_TYPES = new Set([
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
    "application/pdf",
    "text/plain",
  ]);
  const rawType = (att.contentType || "application/octet-stream").split(";")[0]!.trim().toLowerCase();
  const forceDownload = !SAFE_INLINE_TYPES.has(rawType);
  const safeName = att.filename.replace(/["\r\n\\]/g, "_");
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

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "notes:write" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const note = db
    .select({ id: notes.id })
    .from(notes)
    .where(and(eq(notes.id, id), eq(notes.userId, auth.ctx.user.id)))
    .get();
  if (!note) return apiError(404, "NOT_FOUND", "Note not found");

  const fd = await req.formData();
  const file = fd.get("file");
  if (!(file instanceof File)) {
    return apiError(400, "VALIDATION_ERROR", "Missing file");
  }
  if (file.size > 25 * 1024 * 1024) {
    return apiError(413, "VALIDATION_ERROR", "Attachment exceeds 25 MB limit");
  }

  const buf = Buffer.from(await file.arrayBuffer());
  const attId = newId("natt");
  const blobKey = `notes/${id}/${attId}`;
  await blobStorage.put(blobKey, buf);

  const row = {
    id: attId,
    noteId: id,
    filename: file.name.slice(0, 255),
    contentType: file.type || "application/octet-stream",
    sizeBytes: buf.length,
    blobKey,
    createdAt: Date.now(),
  };

  db.insert(noteAttachments).values(row).run();

  return apiOk(
    {
      attachment: {
        id: row.id,
        filename: row.filename,
        contentType: row.contentType,
        sizeBytes: row.sizeBytes,
        url: `/api/v1/notes/${id}/attachments?attId=${row.id}`,
      },
    },
    201,
  );
}
