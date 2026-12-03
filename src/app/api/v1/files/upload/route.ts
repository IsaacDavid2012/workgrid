import { apiError, apiOk } from "@/lib/http";
import { newId } from "@/lib/id";
import { authenticateRequest } from "@/modules/auth/guard";
import { appendUploadChunk } from "@/modules/files/drive";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "files:write" });
  if (!auth.ok) return auth.response;

  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Expected multipart/form-data");
  }

  const file = fd.get("chunk") ?? fd.get("file");
  if (!(file instanceof File)) {
    return apiError(400, "VALIDATION_ERROR", "Missing file or chunk field");
  }

  const uploadId = String(fd.get("uploadId") || newId("fil"));
  const chunkIndex = Number(fd.get("chunkIndex") ?? 0);
  const totalChunks = Number(fd.get("totalChunks") ?? 1);
  const filename = String(fd.get("filename") || file.name || "upload.bin");
  const contentType = String(fd.get("contentType") || file.type || "application/octet-stream");
  const parentIdRaw = fd.get("parentId");
  const parentId = parentIdRaw && String(parentIdRaw).trim() ? String(parentIdRaw).trim() : null;

  try {
    const chunk = Buffer.from(await file.arrayBuffer());
    const res = await appendUploadChunk({
      userId: auth.ctx.user.id,
      uploadId,
      chunkIndex,
      totalChunks,
      filename,
      contentType,
      parentId,
      chunk,
    });
    return apiOk(res, res.complete ? 201 : 202);
  } catch (err) {
    return apiError(400, "VALIDATION_ERROR", err instanceof Error ? err.message : "Upload failed");
  }
}
