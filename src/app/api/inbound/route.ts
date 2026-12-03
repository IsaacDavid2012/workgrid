import { getConfig } from "@/lib/config";
import { apiError, apiOk, getClientIp } from "@/lib/http";
import { rateLimiter } from "@/lib/rate-limit";
import { acceptInboundEmail, verifyInboundHmac } from "@/modules/mail/inbound";

export const dynamic = "force-dynamic";

async function readBoundedBody(req: Request, maxBytes: number): Promise<Buffer | null> {
  const contentLength = Number(req.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return null;
  }
  if (!req.body) {
    const buf = Buffer.from(await req.arrayBuffer());
    return buf.length > maxBytes ? null : buf;
  }
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const rl = rateLimiter.check(`inbound:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return apiError(429, "RATE_LIMITED", "Too many inbound requests", undefined, {
      "Retry-After": String(rl.retryAfterSec),
    });
  }

  const timestamp = req.headers.get("x-workgrid-timestamp") || "";
  const fromAddr = req.headers.get("x-workgrid-from") || "";
  const toAddr = req.headers.get("x-workgrid-to") || "";
  const signature = req.headers.get("x-workgrid-signature") || "";

  if (!timestamp || !toAddr || !signature) {
    return apiError(400, "VALIDATION_ERROR", "Missing required inbound relay headers");
  }

  const maxBytes = getConfig().mail.maxInboundBytes;
  const rawBody = await readBoundedBody(req, maxBytes);
  if (rawBody === null) {
    return apiError(413, "VALIDATION_ERROR", "Inbound MIME payload exceeds maximum allowed size");
  }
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
