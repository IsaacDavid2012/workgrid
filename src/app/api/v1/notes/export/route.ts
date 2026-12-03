import { NextResponse } from "next/server";
import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { exportNotesZip, importNotesFromFile } from "@/modules/notes/service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "notes:read" });
  if (!auth.ok) return auth.response;

  const zipBuffer = await exportNotesZip(auth.ctx.user.id);
  return new NextResponse(new Uint8Array(zipBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="workgrid-notes.zip"',
    },
  });
}

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "notes:write" });
  if (!auth.ok) return auth.response;

  const fd = await req.formData();
  const file = fd.get("file");
  if (!(file instanceof File)) {
    return apiError(400, "VALIDATION_ERROR", "Missing .md or .zip file");
  }
  if (file.size > 50 * 1024 * 1024) {
    return apiError(413, "VALIDATION_ERROR", "Import file exceeds 50 MB limit");
  }

  const buf = Buffer.from(await file.arrayBuffer());
  const result = await importNotesFromFile(auth.ctx.user.id, file.name, buf);
  return apiOk(result, 201);
}
