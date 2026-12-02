import { cookies } from "next/headers";
import { count } from "drizzle-orm";
import { getDb } from "@/db/index";
import { users, type UserRow } from "@/db/schema";
import { findSessionByToken, SESSION_COOKIE_NAME } from "@/modules/auth/session";

export function checkNeedsSetup(): boolean {
  const db = getDb();
  const row = db.select({ total: count() }).from(users).get();
  return (row?.total ?? 0) === 0;
}

export async function getServerSessionUser(): Promise<UserRow | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const resolved = findSessionByToken(token);
  return resolved?.user ?? null;
}
