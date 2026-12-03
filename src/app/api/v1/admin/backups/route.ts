import fs from "node:fs";
import { NextResponse } from "next/server";
import { apiError, apiOk } from "@/lib/http";
import { writeAuditLog } from "@/modules/auth/audit";
import { authenticateRequest } from "@/modules/auth/guard";
import {
  createFullBackup,
  getBackupFilePath,
  listBackups,
} from "@/modules/backups/service";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const downloadId = new URL(req.url).searchParams.get("download");
  const auth = authenticateRequest(
    req,
    downloadId
      ? { requireAdmin: true, requireStepUp: true, allowApiKey: false }
      : { requireAdmin: true },
  );
  if (!auth.ok) return auth.response;

  if (downloadId) {
    try {
      const filePath = getBackupFilePath(downloadId);
      if (!fs.existsSync(filePath)) return apiError(404, "NOT_FOUND", "Backup not found");
      const data = fs.readFileSync(filePath);
      writeAuditLog({
        userId: auth.ctx.user.id,
        actorType: "user",
        action: "admin.backup_downloaded",
        targetType: "backup",
        targetId: downloadId,
        ip: auth.ctx.ip,
        metadata: { sizeBytes: data.length },
      });
      return new NextResponse(new Uint8Array(data), {
        status: 200,
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename="${downloadId}"`,
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch {
      return apiError(400, "VALIDATION_ERROR", "Invalid backup ID");
    }
  }

  return apiOk({ items: listBackups() });
}

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requireAdmin: true });
  if (!auth.ok) return auth.response;

  const backup = await createFullBackup();
  writeAuditLog({
    userId: auth.ctx.user.id,
    actorType: auth.ctx.authType === "api_key" ? "api_key" : "user",
    action: "admin.backup_created",
    targetType: "backup",
    targetId: backup.id,
    ip: auth.ctx.ip,
    metadata: { sizeBytes: backup.sizeBytes },
  });

  return apiOk({ backup }, 201);
}
