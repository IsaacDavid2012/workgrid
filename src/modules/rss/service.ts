import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import sanitizeHtml from "sanitize-html";
import { and, eq, lt } from "drizzle-orm";
import { getDb, getSqlite } from "../../db/index";
import { notes, rssFeeds, rssItems, type RssFeedRow } from "../../db/schema";
import { newId } from "../../lib/id";
import { safeFetch, type SafeFetchOptions } from "../../lib/safe-fetch";
import { enqueueJob } from "../jobs/queue";
import { registerJobHandler } from "../jobs/worker";
import { htmlToMarkdown } from "../notes/markdown";
import { discoverFeedUrls, parseFeedDocument } from "./parser";

const RETENTION_DAYS = 90;

export function sanitizeRssHtml(rawHtml: string): string {
  if (!rawHtml) return "";
  return sanitizeHtml(rawHtml, {
    allowedTags: [
      "a",
      "abbr",
      "b",
      "blockquote",
      "br",
      "code",
      "dd",
      "del",
      "dl",
      "dt",
      "em",
      "figcaption",
      "figure",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "hr",
      "i",
      "img",
      "li",
      "ol",
      "p",
      "pre",
      "q",
      "s",
      "small",
      "span",
      "strong",
      "sub",
      "sup",
      "table",
      "tbody",
      "td",
      "th",
      "thead",
      "tr",
      "u",
      "ul",
    ],
    allowedAttributes: {
      a: ["href", "title", "target", "rel"],
      img: ["src", "alt", "title", "width", "height"],
      code: ["class"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    nonTextTags: ["style", "script", "iframe", "object", "embed", "form", "noscript", "svg"],
    transformTags: {
      a: (tagName, attribs) => ({
        tagName,
        attribs: { ...attribs, target: "_blank", rel: "noopener noreferrer nofollow" },
      }),
      img: (tagName, attribs) => {
        // Strip common 1x1 tracking pixels
        if (attribs.width === "1" || attribs.height === "1") {
          return { tagName: "span", attribs: {} };
        }
        return { tagName, attribs };
      },
    },
  });
}

export async function subscribeToFeed(params: {
  userId: string;
  url: string;
  folderId?: string | null;
  fetchOptions?: SafeFetchOptions;
}): Promise<{ feed: RssFeedRow; addedItems: number }> {
  const initialRes = await safeFetch(params.url, params.fetchOptions);
  if (initialRes.status >= 400) {
    throw new Error(`Feed URL returned HTTP ${initialRes.status}`);
  }

  const contentType = (initialRes.headers.get("content-type") || "").toLowerCase();
  let feedUrl = initialRes.url;
  let bodyText = initialRes.body.toString("utf8");
  let etag = initialRes.headers.get("etag");
  let lastModified = initialRes.headers.get("last-modified");

  // Auto-discover feed URL if user pasted a normal website HTML page
  if (
    contentType.includes("text/html") ||
    bodyText.trim().slice(0, 200).toLowerCase().includes("<!doctype html") ||
    bodyText.trim().slice(0, 200).toLowerCase().includes("<html")
  ) {
    const discovered = discoverFeedUrls(bodyText, initialRes.url);
    if (discovered.length === 0) {
      throw new Error("No RSS, Atom, or JSON feed found on that website");
    }
    feedUrl = discovered[0]!;
    const feedRes = await safeFetch(feedUrl, params.fetchOptions);
    if (feedRes.status >= 400) {
      throw new Error(`Discovered feed returned HTTP ${feedRes.status}`);
    }
    feedUrl = feedRes.url;
    bodyText = feedRes.body.toString("utf8");
    etag = feedRes.headers.get("etag");
    lastModified = feedRes.headers.get("last-modified");
  }

  const parsed = parseFeedDocument(bodyText, feedUrl);
  const db = getDb();
  const now = Date.now();

  const existing = db
    .select()
    .from(rssFeeds)
    .where(and(eq(rssFeeds.userId, params.userId), eq(rssFeeds.feedUrl, feedUrl)))
    .get();

  let feedRow: RssFeedRow;
  if (existing) {
    feedRow = existing;
  } else {
    feedRow = {
      id: newId("fed"),
      userId: params.userId,
      folderId: params.folderId ?? null,
      title: parsed.title,
      feedUrl,
      siteUrl: parsed.siteUrl,
      iconUrl: null,
      etag: etag ?? null,
      lastModified: lastModified ?? null,
      fetchIntervalMin: 30,
      lastFetchedAt: now,
      lastError: null,
      errorCount: 0,
      active: true,
      createdAt: now,
    };
    db.insert(rssFeeds).values(feedRow).run();
  }

  const addedItems = upsertFeedItems(feedRow, parsed.items);
  return { feed: feedRow, addedItems };
}

export function upsertFeedItems(
  feed: RssFeedRow,
  items: ReturnType<typeof parseFeedDocument>["items"],
): number {
  const db = getDb();
  const now = Date.now();
  let added = 0;

  for (const item of items) {
    const res = db
      .insert(rssItems)
      .values({
        id: newId("art"),
        feedId: feed.id,
        userId: feed.userId,
        guid: item.guid,
        url: item.url,
        title: item.title,
        author: item.author,
        summaryHtml: sanitizeRssHtml(item.summaryHtml),
        contentHtml: sanitizeRssHtml(item.contentHtml),
        fullTextHtml: null,
        imageUrl: item.imageUrl,
        publishedAt: item.publishedAt,
        isRead: false,
        isStarred: false,
        savedNoteId: null,
        createdAt: now,
      })
      .onConflictDoNothing()
      .run();
    if (res.changes > 0) added += 1;
  }
  return added;
}

export async function fetchAndSyncFeed(
  feedId: string,
  fetchOptions?: SafeFetchOptions,
): Promise<{ status: "updated" | "not_modified" | "error"; addedItems: number }> {
  const db = getDb();
  const feed = db.select().from(rssFeeds).where(eq(rssFeeds.id, feedId)).get();
  if (!feed) return { status: "error", addedItems: 0 };

  const headers: Record<string, string> = {};
  if (feed.etag) headers["If-None-Match"] = feed.etag;
  if (feed.lastModified) headers["If-Modified-Since"] = feed.lastModified;

  const now = Date.now();
  try {
    const res = await safeFetch(feed.feedUrl, { ...fetchOptions, headers });

    if (res.status === 304) {
      db.update(rssFeeds)
        .set({ lastFetchedAt: now, lastError: null, errorCount: 0 })
        .where(eq(rssFeeds.id, feed.id))
        .run();
      return { status: "not_modified", addedItems: 0 };
    }

    if (res.status >= 400) {
      throw new Error(`HTTP ${res.status}`);
    }

    const parsed = parseFeedDocument(res.body.toString("utf8"), feed.feedUrl);
    const addedItems = upsertFeedItems(feed, parsed.items);

    db.update(rssFeeds)
      .set({
        etag: res.headers.get("etag") ?? feed.etag,
        lastModified: res.headers.get("last-modified") ?? feed.lastModified,
        lastFetchedAt: now,
        lastError: null,
        errorCount: 0,
      })
      .where(eq(rssFeeds.id, feed.id))
      .run();

    return { status: "updated", addedItems };
  } catch (err) {
    const nextErrCount = feed.errorCount + 1;
    const msg = err instanceof Error ? err.message : String(err);
    db.update(rssFeeds)
      .set({
        lastFetchedAt: now,
        lastError: msg.slice(0, 500),
        errorCount: nextErrCount,
        // Pause feed after 10 consecutive errors per docs/08-rss.md
        active: nextErrCount >= 10 ? false : feed.active,
      })
      .where(eq(rssFeeds.id, feed.id))
      .run();
    return { status: "error", addedItems: 0 };
  }
}

export async function fetchFullArticleText(
  userId: string,
  itemId: string,
  fetchOptions?: SafeFetchOptions,
): Promise<string> {
  const db = getDb();
  const item = db
    .select()
    .from(rssItems)
    .where(and(eq(rssItems.id, itemId), eq(rssItems.userId, userId)))
    .get();
  if (!item) throw new Error("RSS item not found");
  if (!item.url) throw new Error("RSS item has no article URL");

  const res = await safeFetch(item.url, fetchOptions);
  if (res.status >= 400) {
    throw new Error(`Article fetch returned HTTP ${res.status}`);
  }

  const html = res.body.toString("utf8");
  const { document } = parseHTML(html);
  const reader = new Readability(document as unknown as Document);
  const article = reader.parse();

  const clean = sanitizeRssHtml(article?.content || item.contentHtml || item.summaryHtml);

  db.update(rssItems)
    .set({ fullTextHtml: clean })
    .where(eq(rssItems.id, item.id))
    .run();

  return clean;
}

export function saveRssItemToNote(
  userId: string,
  itemId: string,
  folderId?: string | null,
): { noteId: string; title: string } {
  const db = getDb();
  const item = db
    .select()
    .from(rssItems)
    .where(and(eq(rssItems.id, itemId), eq(rssItems.userId, userId)))
    .get();
  if (!item) throw new Error("RSS item not found");

  const sourceHtml = item.fullTextHtml || item.contentHtml || item.summaryHtml;
  const bodyMd = htmlToMarkdown(sourceHtml);
  const headerLines = [
    item.url ? `> Source: [${item.url}](${item.url})` : "",
    item.author ? `> Author: ${item.author}` : "",
    "",
    bodyMd,
  ]
    .filter((l, i, arr) => l !== "" || (i > 0 && arr[i - 1] !== ""))
    .join("\n");

  const now = Date.now();
  const noteId = newId("nte");
  db.insert(notes)
    .values({
      id: noteId,
      userId,
      folderId: folderId ?? null,
      title: item.title.slice(0, 200),
      contentMd: headerLines,
      isPinned: false,
      isArchived: false,
      isTrashed: false,
      sourceUrl: item.url || null,
      sourceRssItemId: item.id,
      shareToken: null,
      shareExpiresAt: null,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  db.update(rssItems).set({ savedNoteId: noteId }).where(eq(rssItems.id, item.id)).run();
  return { noteId, title: item.title };
}

export function searchRssItemsForUser(params: {
  userId: string;
  feedId?: string;
  folderId?: string;
  unread?: boolean;
  starred?: boolean;
  query?: string;
  limit?: number;
  cursorPublishedAt?: number;
}) {
  const sqlite = getSqlite();
  const limit = Math.min(100, Math.max(1, params.limit ?? 50));

  const joins: string[] = ["INNER JOIN rss_feeds f ON f.id = i.feed_id"];
  const where: string[] = ["i.user_id = ?"];
  const args: unknown[] = [params.userId];

  if (params.query && params.query.trim()) {
    const terms = params.query
      .trim()
      .split(/\s+/)
      .map((t) => `"${t.replace(/"/g, '""')}"*`)
      .join(" AND ");
    joins.push("INNER JOIN rss_items_fts fts ON fts.rowid = i.rowid");
    where.push("rss_items_fts MATCH ?");
    args.push(terms);
  }

  if (params.feedId) {
    where.push("i.feed_id = ?");
    args.push(params.feedId);
  }
  if (params.folderId) {
    where.push("f.folder_id = ?");
    args.push(params.folderId);
  }
  if (params.unread === true) {
    where.push("i.is_read = 0");
  }
  if (params.starred === true) {
    where.push("i.is_starred = 1");
  }
  if (params.cursorPublishedAt !== undefined) {
    where.push("i.published_at < ?");
    args.push(params.cursorPublishedAt);
  }

  const sqlQuery = `
    SELECT
      i.id,
      i.feed_id AS feedId,
      f.title AS feedTitle,
      i.url,
      i.title,
      i.author,
      i.summary_html AS summaryHtml,
      i.content_html AS contentHtml,
      i.full_text_html AS fullTextHtml,
      i.image_url AS imageUrl,
      i.published_at AS publishedAt,
      i.is_read AS isRead,
      i.is_starred AS isStarred,
      i.saved_note_id AS savedNoteId
    FROM rss_items i
    ${joins.join("\n")}
    WHERE ${where.join(" AND ")}
    ORDER BY i.published_at DESC
    LIMIT ?
  `;
  args.push(limit + 1);

  const rows = sqlite.prepare(sqlQuery).all(...args) as Array<{
    id: string;
    feedId: string;
    feedTitle: string;
    url: string;
    title: string;
    author: string;
    summaryHtml: string;
    contentHtml: string;
    fullTextHtml: string | null;
    imageUrl: string | null;
    publishedAt: number;
    isRead: number;
    isStarred: number;
    savedNoteId: string | null;
  }>;

  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;
  const items = slice.map((r) => ({
    ...r,
    isRead: Boolean(r.isRead),
    isStarred: Boolean(r.isStarred),
  }));

  const nextCursor =
    hasMore && items.length > 0 ? String(items[items.length - 1]!.publishedAt) : null;
  return { items, nextCursor };
}

export function scheduleDueRssFetches(): void {
  const db = getDb();
  const now = Date.now();
  const activeFeeds = db.select().from(rssFeeds).where(eq(rssFeeds.active, true)).all();

  for (const feed of activeFeeds) {
    const intervalMs = Math.max(15, feed.fetchIntervalMin) * 60 * 1000;
    const backoffFactor = Math.min(8, Math.pow(2, feed.errorCount));
    const dueAt = (feed.lastFetchedAt ?? 0) + intervalMs * backoffFactor;
    if (now >= dueAt) {
      enqueueJob("rss.fetch_feed", { feedId: feed.id });
    }
  }

  // Prune read, unstarred items older than RETENTION_DAYS
  const cutoff = now - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  db.delete(rssItems)
    .where(and(eq(rssItems.isRead, true), eq(rssItems.isStarred, false), lt(rssItems.publishedAt, cutoff)))
    .run();
}

export function registerRssJobs(): void {
  registerJobHandler("rss.fetch_feed", async (payload) => {
    const feedId = String(payload.feedId || "");
    if (!feedId) return;
    await fetchAndSyncFeed(feedId);
  });
}
