import { apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { searchRssItemsForUser } from "@/modules/rss/service";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "rss:read" });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const feedId = url.searchParams.get("feedId") || undefined;
  const folderId = url.searchParams.get("folderId") || undefined;
  const unread = url.searchParams.get("unread") === "true" ? true : undefined;
  const starred = url.searchParams.get("starred") === "true" ? true : undefined;
  const query = url.searchParams.get("q") || undefined;
  const limit = Number(url.searchParams.get("limit") || 50);
  const cursorRaw = url.searchParams.get("cursor");
  const cursorPublishedAt = cursorRaw ? Number(cursorRaw) : undefined;

  const result = searchRssItemsForUser({
    userId: auth.ctx.user.id,
    feedId,
    folderId,
    unread,
    starred,
    query,
    limit,
    cursorPublishedAt: Number.isFinite(cursorPublishedAt) ? cursorPublishedAt : undefined,
  });

  return apiOk(result);
}
