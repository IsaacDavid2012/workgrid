import { apiError, apiOk } from "@/lib/http";
import { acceptInboundEmail, verifyInboundHmac } from "@/modules/mail/inbound";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const timestamp = req.headers.get("x-workgrid-timestamp") || "";
  const fromAddr = req.headers.get("x-workgrid-from") || "";
  const toAddr = req.headers.get("x-workgrid-to") || "";
  const signature = req.headers.get("x-workgrid-signature") || "";

  if (!timestamp || !toAddr || !signature) {
    return apiError(400, "VALIDATION_ERROR", "Missing required inbound relay headers");
  }

  const rawBody = Buffer.from(await req.arrayBuffer());
  if (rawBody.length === 0) {
    return apiError(400, "VALIDATION_ERROR", "Empty MIME payload");
  }

  const check = verifyInboundHmac({
    timestamp,
    fromAddr,
    toAddr,
    signature,
    rawBody,
  });

  if (!check.ok) {
    return apiError(401, "UNAUTHORIZED", check.reason || "HMAC verification failed");
  }

  const result = await acceptInboundEmail({
    fromAddr,
    toAddr,
    rawBody,
    fromTrustedRelay: true,
  });

  return apiOk(result, result.decision === "reject" ? 200 : 202);
}
