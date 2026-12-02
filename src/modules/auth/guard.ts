import type { NextResponse } from "next/server";
import type { ApiKeyRow, SessionRow, UserRow } from "../../db/schema";
import { apiError, getClientIp, verifyCsrfOrigin } from "../../lib/http";
import { rateLimiter } from "../../lib/rate-limit";
import { findApiKeyByBearer, type ApiScope } from "./api-keys";
import {
  extractSessionTokenFromRequest,
  findSessionByToken,
  isSessionStepUpFresh,
} from "./session";

export interface AuthContext {
  user: UserRow;
  authType: "session" | "api_key";
  session?: SessionRow;
  apiKey?: ApiKeyRow;
  scopes: ApiScope[] | "*";
  ip: string;
}

export interface GuardOptions {
  requireAdmin?: boolean;
  requiredScope?: ApiScope;
  requireStepUp?: boolean;
  allowApiKey?: boolean;
}

export function authenticateRequest(
  req: Request,
  options: GuardOptions = {},
): { ok: true; ctx: AuthContext } | { ok: false; response: NextResponse } {
  const ip = getClientIp(req);
  const authHeader = req.headers.get("authorization");

  // 1. Bearer API Key authentication (bypasses CSRF Origin check since cookies aren't used)
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    if (options.allowApiKey === false) {
      return {
        ok: false,
        response: apiError(403, "FORBIDDEN", "This endpoint requires a browser session"),
      };
    }

    const token = authHeader.slice(7).trim();
    const resolved = findApiKeyByBearer(token);
    if (!resolved) {
      return {
        ok: false,
        response: apiError(401, "UNAUTHORIZED", "Invalid or revoked API key"),
      };
    }

    const rl = rateLimiter.check(`api:${resolved.apiKey.id}`, 300, 60_000);
    if (!rl.allowed) {
      return {
        ok: false,
        response: apiError(429, "RATE_LIMITED", "API rate limit exceeded", undefined, {
          "Retry-After": String(rl.retryAfterSec),
        }),
      };
    }

    if (options.requireStepUp) {
      return {
        ok: false,
        response: apiError(
          403,
          "STEP_UP_REQUIRED",
          "Sensitive actions require an interactive session with recent verification",
        ),
      };
    }

    if (options.requireAdmin) {
      if (resolved.user.role !== "admin" || !resolved.scopes.includes("admin")) {
        return {
          ok: false,
          response: apiError(403, "FORBIDDEN", "Admin scope required"),
        };
      }
    }

    if (options.requiredScope && !resolved.scopes.includes(options.requiredScope)) {
      return {
        ok: false,
        response: apiError(
          403,
          "FORBIDDEN",
          `API key is missing required scope: ${options.requiredScope}`,
        ),
      };
    }

    return {
      ok: true,
      ctx: {
        user: resolved.user,
        authType: "api_key",
        apiKey: resolved.apiKey,
        scopes: resolved.scopes,
        ip,
      },
    };
  }

  // 2. Cookie Session authentication (strictly enforces CSRF Origin on mutating requests)
  const csrf = verifyCsrfOrigin(req);
  if (!csrf.ok) {
    return {
      ok: false,
      response: apiError(403, "CSRF_FAILED", csrf.reason || "CSRF validation failed"),
    };
  }

  const rawToken = extractSessionTokenFromRequest(req);
  if (!rawToken) {
    return {
      ok: false,
      response: apiError(401, "UNAUTHORIZED", "Authentication required"),
    };
  }

  const resolved = findSessionByToken(rawToken);
  if (!resolved) {
    return {
      ok: false,
      response: apiError(401, "UNAUTHORIZED", "Session expired or invalid"),
    };
  }

  const rl = rateLimiter.check(`usr:${resolved.user.id}`, 300, 60_000);
  if (!rl.allowed) {
    return {
      ok: false,
      response: apiError(429, "RATE_LIMITED", "Too many requests", undefined, {
        "Retry-After": String(rl.retryAfterSec),
      }),
    };
  }

  if (options.requireAdmin && resolved.user.role !== "admin") {
    return {
      ok: false,
      response: apiError(403, "FORBIDDEN", "Administrator access required"),
    };
  }

  if (options.requireStepUp && !isSessionStepUpFresh(resolved.session)) {
    return {
      ok: false,
      response: apiError(
        403,
        "STEP_UP_REQUIRED",
        "Please re-verify your password before performing this sensitive action",
      ),
    };
  }

  return {
    ok: true,
    ctx: {
      user: resolved.user,
      authType: "session",
      session: resolved.session,
      scopes: "*",
      ip,
    },
  };
}
