import { z } from "zod";
import { apiError, apiOk } from "@/lib/http";
import { writeAuditLog } from "@/modules/auth/audit";
import { authenticateRequest } from "@/modules/auth/guard";
import {
  ensureInboundWebhookSecret,
  getPublicIntegrationStatus,
  saveIntegrationSecrets,
} from "@/modules/integrations/service";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { requireAdmin: true });
  if (!auth.ok) return auth.response;

  return apiOk({ integrations: getPublicIntegrationStatus() });
}

const UpdateIntegrationsSchema = z.object({
  outboundMode: z.enum(["none", "resend", "smtp", "ses"]).optional(),
  resendApiKey: z.string().max(256).optional(),
  smtpUrl: z.string().max(512).optional(),
  sesRegion: z.string().max(64).optional(),
  sesAccessKeyId: z.string().max(128).optional(),
  sesSecretAccessKey: z.string().max(256).optional(),
  inboundWebhookSecret: z.string().max(256).optional(),
  regenerateInboundSecret: z.boolean().optional(),
  aiApiKey: z.string().max(256).optional(),
  aiApiUrl: z
    .string()
    .max(512)
    .refine((v) => !v.trim() || /^https?:\/\//i.test(v.trim()), "AI API URL must be http:// or https://")
    .optional(),
  aiModel: z.string().max(128).optional(),
});

export async function PATCH(req: Request) {
  const auth = authenticateRequest(req, {
    requireAdmin: true,
    requireStepUp: true,
    allowApiKey: false,
  });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = UpdateIntegrationsSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message || "Invalid integration settings",
    );
  }

  const d = parsed.data;
  saveIntegrationSecrets({
    outboundMode: d.outboundMode,
    resendApiKey: d.resendApiKey,
    smtpUrl: d.smtpUrl,
    sesRegion: d.sesRegion,
    sesAccessKeyId: d.sesAccessKeyId,
    sesSecretAccessKey: d.sesSecretAccessKey,
    inboundWebhookSecret: d.regenerateInboundSecret ? "" : d.inboundWebhookSecret,
    aiApiKey: d.aiApiKey,
    aiApiUrl: d.aiApiUrl,
    aiModel: d.aiModel,
  });

  let generatedInboundSecret: string | undefined;
  if (d.regenerateInboundSecret) {
    generatedInboundSecret = ensureInboundWebhookSecret();
  }

  writeAuditLog({
    userId: auth.ctx.user.id,
    actorType: auth.ctx.authType === "api_key" ? "api_key" : "user",
    action: "admin.integrations_updated",
    targetType: "system_kv",
    targetId: "integration_secrets_v1",
    ip: auth.ctx.ip,
    metadata: {
      outboundMode: d.outboundMode ?? null,
      regeneratedInboundSecret: Boolean(d.regenerateInboundSecret),
    },
  });

  return apiOk({
    integrations: getPublicIntegrationStatus(),
    ...(generatedInboundSecret ? { generatedInboundSecret } : {}),
  });
}
