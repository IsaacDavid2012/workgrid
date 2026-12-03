import { and, eq, inArray, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { rssFeeds, rssItems } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";

export const dynamic = "force-dynamic";

const MarkReadSchema = z.object({
  feedId: z.string().optional(),
  folderId: z.string().optional(),
  before: z.number().int().optional(),
});

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "rss:write" });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const parsed = MarkReadSchema.safeParse(body);
  if (!parsed.success) return apiError(400, "VALIDATION_ERROR", "Invalid mark-read request");

  const db = getDb();
  const conds = [eq(rssItems.userId, auth.ctx.user.id), eq(rssItems.isRead, false)];

  if (parsed.data.feedId) {
    conds.push(eq(rssItems.feedId, parsed.data.feedId));
  } else if (parsed.data.folderId) {
    const feedIds = db
      .select({ id: rssFeeds.id })
      .from(rssFeeds)
      .where(
        and(eq(rssFeeds.userId, auth.ctx.user.id), eq(rssFeeds.folderId, parsed.data.folderId)),
      )
      .all()
      .map((f) => f.id);
    if (feedIds.length === 0) return apiOk({ markedRead: 0 });
    conds.push(inArray(rssItems.feedId, feedIds));
  }

  if (parsed.data.before) {
    conds.push(lte(rssItems.publishedAt, parsed.data.before));
  }

  const res = db
    .update(rssItems)
    .set({ isRead: true })
    .where(and(...conds))
    .run();

  return apiOk({ markedRead: res.changes });
}
