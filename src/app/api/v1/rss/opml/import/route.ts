import { and, eq } from "drizzle-orm";
import { getDb } from "@/db/index";
import { rssFeeds, rssFolders } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { newId } from "@/lib/id";
import { authenticateRequest } from "@/modules/auth/guard";
import { enqueueJob } from "@/modules/jobs/queue";
import { parseOpml } from "@/modules/rss/parser";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "rss:write" });
  if (!auth.ok) return auth.response;

  const ct = req.headers.get("content-type") || "";
  let xmlText = "";
  if (ct.includes("multipart/form-data")) {
    const fd = await req.formData();
    const file = fd.get("file");
    if (!(file instanceof File)) return apiError(400, "VALIDATION_ERROR", "Missing OPML file");
    xmlText = await file.text();
  } else if (ct.includes("application/json")) {
    const body = (await req.json()) as { opml?: string };
    xmlText = body.opml || "";
  } else {
    xmlText = await req.text();
  }

  let entries;
  try {
    entries = parseOpml(xmlText);
  } catch (err) {
    return apiError(400, "VALIDATION_ERROR", err instanceof Error ? err.message : "Invalid OPML");
  }

  const db = getDb();
  const now = Date.now();
  const folderCache = new Map<string, string>();
  let added = 0;

  for (const entry of entries.slice(0, 500)) {
    let folderId: string | null = null;
    if (entry.folderName) {
      const key = entry.folderName.toLowerCase();
      folderId = folderCache.get(key) ?? null;
      if (!folderId) {
        const existingF = db
          .select()
          .from(rssFolders)
          .where(and(eq(rssFolders.userId, auth.ctx.user.id), eq(rssFolders.name, entry.folderName)))
          .get();
        if (existingF) {
          folderId = existingF.id;
        } else {
          folderId = newId("rfld");
          db.insert(rssFolders)
            .values({
              id: folderId,
              userId: auth.ctx.user.id,
              name: entry.folderName.slice(0, 80),
              sortOrder: 0,
              createdAt: now,
            })
            .onConflictDoNothing()
            .run();
        }
        folderCache.set(key, folderId);
      }
    }

    const feedId = newId("fed");
    const res = db
      .insert(rssFeeds)
      .values({
        id: feedId,
        userId: auth.ctx.user.id,
        folderId,
        title: entry.title.slice(0, 200),
        feedUrl: entry.feedUrl.slice(0, 1000),
        siteUrl: entry.siteUrl.slice(0, 500),
        iconUrl: null,
        etag: null,
        lastModified: null,
        fetchIntervalMin: 30,
        lastFetchedAt: null,
        lastError: null,
        errorCount: 0,
        active: true,
        createdAt: now,
      })
      .onConflictDoNothing()
      .run();

    if (res.changes > 0) {
      added += 1;
      // Stagger initial fetches via persistent background_jobs queue
      enqueueJob("rss.fetch_feed", { feedId }, { runAt: now + added * 500 });
    }
  }

  return apiOk({ totalInOpml: entries.length, imported: added }, 201);
}
