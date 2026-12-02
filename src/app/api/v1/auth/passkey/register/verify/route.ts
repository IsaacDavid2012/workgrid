import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import { apiError, apiOk } from "@/lib/http";
import { writeAuditLog } from "@/modules/auth/audit";
import { authenticateRequest } from "@/modules/auth/guard";
import { verifyAndSavePasskeyRegistration } from "@/modules/auth/passkeys";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { allowApiKey: false, requireStepUp: true });
  if (!auth.ok) return auth.response;

  let body: { response?: RegistrationResponseJSON; name?: string };
  try {
    body = (await req.json()) as { response?: RegistrationResponseJSON; name?: string };
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  if (!body.response) {
    return apiError(400, "VALIDATION_ERROR", "Missing WebAuthn registration response");
  }

  try {
    const saved = await verifyAndSavePasskeyRegistration(
      auth.ctx.user,
      body.response,
      body.name || "Passkey",
    );
    writeAuditLog({
      userId: auth.ctx.user.id,
      actorType: "user",
      action: "auth.passkey_registered",
      targetType: "passkey",
      targetId: saved.id,
      ip: auth.ctx.ip,
      metadata: { name: saved.name },
    });
    return apiOk(
      {
        passkey: {
          id: saved.id,
          name: saved.name,
          createdAt: saved.createdAt,
        },
      },
      201,
    );
  } catch (err) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      err instanceof Error ? err.message : "Passkey registration failed",
    );
  }
}
