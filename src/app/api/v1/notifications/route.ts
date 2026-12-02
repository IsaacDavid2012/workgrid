import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db/index";
import { notifications } from "@/db/schema";
import { apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 50)));
  const db = getDb();

  const items = db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, auth.ctx.user.id))
    .orderBy(desc(notifications.createdAt))
    .limit(limit)
    .all();

  const unreadCount = db
    .select({ id: notifications.id })
    .from(notifications)
    .where(and(eq(notifications.userId, auth.ctx.user.id), isNull(notifications.readAt)))
    .all().length;

  return apiOk({ items, unreadCount });
}
