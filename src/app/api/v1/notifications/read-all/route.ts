import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db/index";
import { notifications } from "@/db/schema";
import { apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";

export const dynamic = "force-dynamic";

export function POST(req: Request) {
  const auth = authenticateRequest(req);
  if (!auth.ok) return auth.response;

  const db = getDb();
  const res = db
    .update(notifications)
    .set({ readAt: Date.now() })
    .where(and(eq(notifications.userId, auth.ctx.user.id), isNull(notifications.readAt)))
    .run();

  return apiOk({ ok: true, markedRead: res.changes });
}
