import { apiError, apiOk } from "@/lib/http";
import { writeAuditLog } from "@/modules/auth/audit";
import { authenticateRequest } from "@/modules/auth/guard";
import { restoreFromBackup } from "@/modules/backups/service";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  // Per docs/13-security.md: restoring backups requires admin + fresh step-up auth
  const auth = authenticateRequest(req, {
    requireAdmin: true,
    requireStepUp: true,
    allowApiKey: false,
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  try {
    const res = await restoreFromBackup(id);
    writeAuditLog({
      userId: auth.ctx.user.id,
      actorType: "user",
      action: "admin.backup_restored",
      targetType: "backup",
      targetId: id,
      ip: auth.ctx.ip,
      metadata: { restoredBlobs: res.restoredBlobs },
    });
    return apiOk({ restored: true, restoredBlobs: res.restoredBlobs });
  } catch (err) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      err instanceof Error ? err.message : "Restore failed",
    );
  }
}
