import { NextResponse } from "next/server";
import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { listMountedDirectory, readMountedFile } from "@/modules/files/mounted";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "files:read" });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const relPath = url.searchParams.get("path") || "";
  const download = url.searchParams.get("download") === "1";

  try {
    if (download) {
      const file = readMountedFile(relPath);
      const safeName = file.filename.replace(/["\r\n\\]/g, "_");
      return new NextResponse(new Uint8Array(file.buffer), {
        status: 200,
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": `attachment; filename="${safeName}"`,
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    const listing = listMountedDirectory(relPath);
    return apiOk(listing);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid mounted path";
    const status = msg.toLowerCase().includes("traversal") || msg.toLowerCase().includes("escape")
      ? 403
      : 400;
    return apiError(status, status === 403 ? "FORBIDDEN" : "VALIDATION_ERROR", msg);
  }
}
