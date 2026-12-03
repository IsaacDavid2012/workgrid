import { and, eq, gt, ne } from "drizzle-orm";
import type { NextResponse } from "next/server";
import { getDb } from "../../db/index";
import { sessions, users, type SessionRow, type UserRow } from "../../db/schema";
import { getConfig } from "../../lib/config";
import { randomToken, sha256Hex } from "../../lib/crypto";
import { newId } from "../../lib/id";

export const SESSION_COOKIE_NAME = "wg_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const STEP_UP_WINDOW_MS = 5 * 60 * 1000; // 5 minutes

export interface CreatedSession {
  session: SessionRow;
  rawToken: string;
}

export function createSession(
  userId: string,
  ip: string,
  userAgent: string,
): CreatedSession {
  const db = getDb();
  const rawToken = randomToken(32); // 256-bit cryptographically random token
  const tokenHash = sha256Hex(rawToken);
  const now = Date.now();
  const row: SessionRow = {
    id: newId("ses"),
    userId,
    tokenHash,
    ip,
    userAgent: userAgent.slice(0, 512),
    lastVerifiedAt: now,
    expiresAt: now + SESSION_TTL_MS,
    createdAt: now,
  };
  db.insert(sessions).values(row).run();
  return { session: row, rawToken };
}

export function setSessionCookie(res: NextResponse, rawToken: string): void {
  const { isHttps } = getConfig();
  res.cookies.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: isHttps,
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export function clearSessionCookie(res: NextResponse): void {
  const { isHttps } = getConfig();
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: isHttps,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export function extractSessionTokenFromRequest(req: Request): string | null {
  const cookieHeader = req.headers.get("cookie");
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (name === SESSION_COOKIE_NAME) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function findSessionByToken(
  rawToken: string,
): { session: SessionRow; user: UserRow } | null {
  const db = getDb();
  const tokenHash = sha256Hex(rawToken);
  const now = Date.now();
  const row = db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
    .get();

  if (!row || row.user.disabled) return null;
  return row;
}

export function deleteSessionById(sessionId: string): void {
  const db = getDb();
  db.delete(sessions).where(eq(sessions.id, sessionId)).run();
}

export function revokeOtherSessions(userId: string, keepSessionId?: string): void {
  const db = getDb();
  if (keepSessionId) {
    db.delete(sessions)
      .where(and(eq(sessions.userId, userId), ne(sessions.id, keepSessionId)))
      .run();
  } else {
    db.delete(sessions).where(eq(sessions.userId, userId)).run();
  }
}

export function markSessionStepUpVerified(sessionId: string): void {
  const db = getDb();
  db.update(sessions)
    .set({ lastVerifiedAt: Date.now() })
    .where(eq(sessions.id, sessionId))
    .run();
}

export function isSessionStepUpFresh(session: SessionRow): boolean {
  return Date.now() - session.lastVerifiedAt <= STEP_UP_WINDOW_MS;
}
