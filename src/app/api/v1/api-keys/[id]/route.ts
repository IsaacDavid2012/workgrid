import { apiError, apiOk } from "@/lib/http";
import { revokeApiKey } from "@/modules/auth/api-keys";
import { writeAuditLog } from "@/modules/auth/audit";
import { authenticateRequest } from "@/modules/auth/guard";

export const dynamic = "force-dynamic";

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { allowApiKey: false });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const revoked = revokeApiKey(auth.ctx.user.id, id);
  if (!revoked) {
    return apiError(404, "NOT_FOUND", "API key not found or already revoked");
  }

  writeAuditLog({
    userId: auth.ctx.user.id,
    actorType: "user",
    action: "api_key.revoked",
    targetType: "api_key",
    targetId: id,
    ip: auth.ctx.ip,
  });

  return apiOk({ revoked: true });
}
