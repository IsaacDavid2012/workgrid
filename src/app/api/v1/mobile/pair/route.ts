import QRCode from "qrcode";
import { getConfig } from "@/lib/config";
import { apiOk } from "@/lib/http";
import { createApiKey } from "@/modules/auth/api-keys";
import { writeAuditLog } from "@/modules/auth/audit";
import { authenticateRequest } from "@/modules/auth/guard";

export const dynamic = "force-dynamic";

/**
 * Generates a one-time QR code + `workgrid://pair?...` deep link
 * with a scoped mobile API key for pairing the Capacitor native iOS/Android app.
 */
export async function POST(req: Request) {
  const auth = authenticateRequest(req, { allowApiKey: false, requireStepUp: true });
  if (!auth.ok) return auth.response;

  const { row, rawKey } = createApiKey({
    userId: auth.ctx.user.id,
    name: `Mobile App (${new Date().toISOString().slice(0, 10)})`,
    scopes: [
      "mail:read",
      "mail:write",
      "mail:send",
      "calendar:read",
      "calendar:write",
      "notes:read",
      "notes:write",
      "rss:read",
      "rss:write",
      "files:read",
      "files:write",
      "contacts:read",
      "contacts:write",
    ],
  });

  const { appUrl } = getConfig();
  const pairingUri = `workgrid://pair?url=${encodeURIComponent(appUrl)}&token=${encodeURIComponent(rawKey)}`;
  const qrCodeDataUrl = await QRCode.toDataURL(pairingUri, { width: 260, margin: 2 });

  writeAuditLog({
    userId: auth.ctx.user.id,
    actorType: "user",
    action: "mobile.pairing_qr_generated",
    targetType: "api_key",
    targetId: row.id,
    ip: auth.ctx.ip,
  });

  return apiOk({
    apiKeyId: row.id,
    pairingUri,
    qrCodeDataUrl,
  });
}
