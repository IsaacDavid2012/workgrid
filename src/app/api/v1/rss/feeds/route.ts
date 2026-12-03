import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { rssFeeds, rssItems } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { subscribeToFeed } from "@/modules/rss/service";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "rss:read" });
  if (!auth.ok) return auth.response;

  const db = getDb();
  const feeds = db
    .select()
    .from(rssFeeds)
    .where(eq(rssFeeds.userId, auth.ctx.user.id))
    .orderBy(asc(rssFeeds.title))
    .all();

  const unreadRows = db
    .select({
      feedId: rssItems.feedId,
      unreadCount: sql<number>`COUNT(*)`,
    })
    .from(rssItems)
    .where(and(eq(rssItems.userId, auth.ctx.user.id), eq(rssItems.isRead, false)))
    .groupBy(rssItems.feedId)
    .all();

  const unreadMap = new Map(unreadRows.map((r) => [r.feedId, Number(r.unreadCount)]));

  return apiOk({
    items: feeds.map((f) => ({
      ...f,
      unreadCount: unreadMap.get(f.id) ?? 0,
    })),
  });
}

const SubscribeSchema = z.object({
  url: z.string().url().max(1000),
  folderId: z.string().nullable().optional(),
});

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "rss:write" });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }
  const parsed = SubscribeSchema.safeParse(body);
  if (!parsed.success) return apiError(400, "VALIDATION_ERROR", "Valid feed or website URL required");

  try {
    const result = await subscribeToFeed({
      userId: auth.ctx.user.id,
      url: parsed.data.url,
      folderId: parsed.data.folderId ?? null,
    });
    return apiOk(result, 201);
  } catch (err) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      err instanceof Error ? err.message : "Failed to subscribe to feed",
    );
  }
}

export async function DELETE(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "rss:write" });
  if (!auth.ok) return auth.response;

  const id = new URL(req.url).searchParams.get("id");
  if (!id) return apiError(400, "VALIDATION_ERROR", "id query param is required");

  const db = getDb();
  const res = db
    .delete(rssFeeds)
    .where(and(eq(rssFeeds.id, id), eq(rssFeeds.userId, auth.ctx.user.id)))
    .run();
  if (res.changes === 0) return apiError(404, "NOT_FOUND", "Feed not found");
  return apiOk({ deleted: true });
}
