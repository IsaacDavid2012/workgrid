import { NextResponse } from "next/server";
import type { IncomingMessage } from "node:http";
import { getConfig } from "./config";
export { getSecurityHeaders } from "./security-headers";

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "STEP_UP_REQUIRED"
  | "CSRF_FAILED"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR"
  | "TOTP_REQUIRED";

export function apiError(
  status: number,
  code: ErrorCode,
  message: string,
  fields?: Record<string, string>,
  extraHeaders?: Record<string, string>,
): NextResponse {
  const res = NextResponse.json(
    {
      error: {
        code,
        message,
        ...(fields && Object.keys(fields).length > 0 ? { fields } : {}),
      },
    },
    { status },
  );
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.headers.set(k, v);
    }
  }
  return res;
}

export function apiOk<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data, { status });
}

/**
 * Extracts the client IP address.
 * Only trusts X-Forwarded-For / CF-Connecting-IP when TRUST_PROXY=1.
 */
export function getClientIp(req: Request | IncomingMessage): string {
  const { trustProxy } = getConfig();

  const getHeader = (name: string): string | null => {
    if ("headers" in req && req.headers instanceof Headers) {
      return req.headers.get(name);
    }
    const raw = (req as IncomingMessage).headers[name.toLowerCase()];
    if (Array.isArray(raw)) return raw[0] ?? null;
    return raw ?? null;
  };

  if (trustProxy) {
    if (process.env.TRUST_PROXY?.trim().toLowerCase() === "cloudflare") {
      const cfIp = getHeader("cf-connecting-ip");
      if (cfIp) return cfIp.trim();
    }
    const realIp = getHeader("x-real-ip");
    if (realIp) return realIp.trim();
    const xff = getHeader("x-forwarded-for");
    if (xff) {
      // Rightmost hop is appended by the trusted reverse proxy (leftmost is client-spoofable)
      const parts = xff
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const rightmost = parts[parts.length - 1];
      if (rightmost) return rightmost;
    }
  }

  // Fallback to socket remote address when available (custom HTTP server)
  if ("socket" in req && req.socket?.remoteAddress) {
    return req.socket.remoteAddress.replace(/^::ffff:/, "");
  }
  const forwardedByServer = getHeader("x-workgrid-remote-ip");
  if (forwardedByServer) return forwardedByServer.trim();

  return "127.0.0.1";
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Validates Origin (or Referer fallback) against APP_URL origin on mutating requests.
 * Requests authenticated via Bearer API key bypass CSRF checks (handled by caller).
 */
export function verifyCsrfOrigin(req: Request): { ok: boolean; reason?: string } {
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
    return { ok: true };
  }

  const expectedOrigin = getConfig().appOrigin;
  const origin = req.headers.get("origin");
  if (origin) {
    if (origin === expectedOrigin) return { ok: true };
    return { ok: false, reason: `Origin mismatch: expected ${expectedOrigin}` };
  }

  const referer = req.headers.get("referer");
  if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      if (refOrigin === expectedOrigin) return { ok: true };
      return { ok: false, reason: `Referer origin mismatch: expected ${expectedOrigin}` };
    } catch {
      return { ok: false, reason: "Invalid Referer header" };
    }
  }

  return { ok: false, reason: "Missing Origin header on state-changing request" };
}
