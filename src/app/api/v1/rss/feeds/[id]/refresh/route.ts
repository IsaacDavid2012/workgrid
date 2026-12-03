import { and, eq } from "drizzle-orm";
import { getDb } from "@/db/index";
import { rssFeeds } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { fetchAndSyncFeed } from "@/modules/rss/service";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "rss:write" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const feed = db
    .select()
    .from(rssFeeds)
    .where(and(eq(rssFeeds.id, id), eq(rssFeeds.userId, auth.ctx.user.id)))
    .get();
  if (!feed) return apiError(404, "NOT_FOUND", "Feed not found");

  const result = await fetchAndSyncFeed(feed.id);
  return apiOk(result);
}
