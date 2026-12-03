import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db/index";
import { rssFeeds, rssFolders } from "@/db/schema";
import { authenticateRequest } from "@/modules/auth/guard";
import { serializeOpml } from "@/modules/rss/parser";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "rss:read" });
  if (!auth.ok) return auth.response;

  const db = getDb();
  const folders = db
    .select({ id: rssFolders.id, name: rssFolders.name })
    .from(rssFolders)
    .where(eq(rssFolders.userId, auth.ctx.user.id))
    .all();

  const feeds = db
    .select({
      title: rssFeeds.title,
      feedUrl: rssFeeds.feedUrl,
      siteUrl: rssFeeds.siteUrl,
      folderId: rssFeeds.folderId,
    })
    .from(rssFeeds)
    .where(eq(rssFeeds.userId, auth.ctx.user.id))
    .all();

  const xml = serializeOpml(folders, feeds);
  return new NextResponse(xml, {
    status: 200,
    headers: {
      "Content-Type": "text/x-opml+xml; charset=utf-8",
      "Content-Disposition": 'attachment; filename="workgrid-feeds.opml"',
    },
  });
}
