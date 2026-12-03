import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import JSZip from "jszip";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetConfigForTests } from "@/lib/config";
import { closeDb, getDb } from "@/db/index";
import { runMigrations } from "@/db/migrate";
import { notes, rssItems } from "@/db/schema";
import { rateLimiter } from "@/lib/rate-limit";
import { isBlockedIp, safeFetch, validatePublicUrl } from "@/lib/safe-fetch";
import { ensureBrandingInitialized } from "@/modules/branding/service";
import { exportNotesZip, getBacklinksForNote, searchNotesForUser } from "@/modules/notes/service";
import { discoverFeedUrls, parseFeedDocument, parseOpml } from "@/modules/rss/parser";
import { fetchAndSyncFeed, saveRssItemToNote, subscribeToFeed } from "@/modules/rss/service";

import { POST as completeSetup } from "@/app/api/v1/setup/complete/route";
import { POST as createNote } from "@/app/api/v1/notes/route";
import { GET as getNote, PATCH as patchNote } from "@/app/api/v1/notes/[id]/route";
import { GET as listRevisions, POST as restoreRevision } from "@/app/api/v1/notes/[id]/revisions/route";
import { POST as shareNote } from "@/app/api/v1/notes/[id]/share/route";
import { POST as importOpmlRoute } from "@/app/api/v1/rss/opml/import/route";
import { GET as exportOpmlRoute } from "@/app/api/v1/rss/opml/export/route";
import { GET as globalSearchRoute } from "@/app/api/v1/search/route";

const ORIGIN = "http://localhost:3000";
let tmpDir: string;

function extractCookie(res: Response): string {
  const setCookie = res.headers.get("set-cookie");
  if (!setCookie) throw new Error("Expected Set-Cookie header");
  return setCookie.split(";")[0]!;
}

function makeReq(
  urlPath: string,
  options: { method?: string; body?: unknown; cookie?: string } = {},
): Request {
  const headers = new Headers({ origin: ORIGIN });
  if (options.body !== undefined) headers.set("content-type", "application/json");
  if (options.cookie) headers.set("cookie", options.cookie);
  return new Request(`${ORIGIN}${urlPath}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "workgrid-notes-rss-test-"));
  process.env.DATA_DIR = tmpDir;
  process.env.APP_URL = ORIGIN;
  process.env.ENCRYPTION_KEY = "d".repeat(64);
  resetConfigForTests();
  await runMigrations();
  ensureBrandingInitialized();
});

beforeEach(() => {
  rateLimiter.clear();
});

afterAll(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("Phase 3: SSRF Guard, XXE Rejection, Notes FTS5/Backlinks/ZIP & RSS/OPML", () => {
  let adminCookie = "";
  let userId = "";

  it("blocks all private, loopback, metadata, Tailscale, IPv6 ULA IPs and SSRF redirect hops", async () => {
    const blocked = [
      "127.0.0.1",
      "10.0.0.5",
      "172.16.0.1",
      "192.168.1.42",
      "169.254.169.254", // Cloud metadata
      "100.64.0.1", // CGNAT / Tailscale
      "100.100.100.100",
      "::1",
      "::ffff:127.0.0.1",
      "fc00::1",
      "fd12:3456::1",
      "fe80::1",
    ];
    for (const ip of blocked) {
      expect(isBlockedIp(ip)).toBe(true);
    }
    expect(isBlockedIp("93.184.216.34")).toBe(false);
    expect(isBlockedIp("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);

    // Reject disallowed ports and schemes
    await expect(validatePublicUrl("http://93.184.216.34:8080/feed")).rejects.toThrow();
    await expect(validatePublicUrl("file:///etc/passwd")).rejects.toThrow();
    await expect(validatePublicUrl("http://169.254.169.254/latest/meta-data/")).rejects.toThrow();

    // Reject redirect hop to private metadata IP!
    const fakeLookup = async (host: string) => {
      if (host === "public.example") return [{ address: "93.184.216.34" }];
      return [{ address: "169.254.169.254" }];
    };
    const fakeFetch: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data/" },
      });

    await expect(
      safeFetch("https://public.example/rss.xml", { lookup: fakeLookup, fetchImpl: fakeFetch }),
    ).rejects.toThrow(/Blocked/i);
  });

  it("rejects XXE and XML bomb DTD/ENTITY payloads in RSS and OPML", () => {
    const xxeFeed = `<?xml version="1.0"?>
<!DOCTYPE foo [ <!ENTITY xxe SYSTEM "file:///etc/passwd"> ]>
<rss version="2.0"><channel><title>&xxe;</title></channel></rss>`;

    expect(() => parseFeedDocument(xxeFeed, "https://evil.example/rss")).toThrow(/forbidden/i);

    const billionLaughsOpml = `<?xml version="1.0"?>
<!DOCTYPE lolz [ <!ENTITY lol "lol"> ]>
<opml version="2.0"><body><outline text="&lol;"/></body></opml>`;

    expect(() => parseOpml(billionLaughsOpml)).toThrow(/forbidden/i);
  });

  it("parses RSS 2.0, Atom 1.0, JSON Feed 1.1, and HTML auto-discovery", () => {
    const html = `<html><head><link rel="alternate" type="application/rss+xml" href="/feed.xml"></head></html>`;
    expect(discoverFeedUrls(html, "https://blog.example.com/posts")).toEqual([
      "https://blog.example.com/feed.xml",
    ]);

    const jsonFeed = parseFeedDocument(
      JSON.stringify({
        version: "https://jsonfeed.org/version/1.1",
        title: "JSON Tech",
        items: [{ id: "1", title: "Hello JSON", content_html: "<p>Body</p>" }],
      }),
      "https://example.com/feed.json",
    );
    expect(jsonFeed.title).toBe("JSON Tech");
    expect(jsonFeed.items).toHaveLength(1);

    const atom = parseFeedDocument(
      `<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom News</title><entry><id>a1</id><title>Atom Post</title><link href="https://example.com/a1"/><summary>Sum</summary></entry></feed>`,
      "https://example.com/atom.xml",
    );
    expect(atom.title).toBe("Atom News");
    expect(atom.items[0]!.url).toBe("https://example.com/a1");
  });

  it("sets up user, imports & exports OPML 2.0, subscribes with ETag 304, and converts RSS -> Notes", async () => {
    const setupRes = await completeSetup(
      makeReq("/api/v1/setup/complete", {
        method: "POST",
        body: {
          email: "reader@workgrid.test",
          displayName: "Reader",
          password: "NotesRssPassword!2026",
        },
      }),
    );
    expect(setupRes.status).toBe(201);
    adminCookie = extractCookie(setupRes);
    userId = (await setupRes.json()).user.id;

    // OPML import & export round-trip
    const opmlXml = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0"><body>
  <outline text="Tech">
    <outline type="rss" text="HN Frontpage" xmlUrl="https://hn.example/rss" htmlUrl="https://hn.example"/>
  </outline>
</body></opml>`;

    const impRes = await importOpmlRoute(
      makeReq("/api/v1/rss/opml/import", {
        method: "POST",
        cookie: adminCookie,
        body: { opml: opmlXml },
      }),
    );
    expect(impRes.status).toBe(201);
    expect((await impRes.json()).imported).toBe(1);

    const expRes = exportOpmlRoute(makeReq("/api/v1/rss/opml/export", { cookie: adminCookie }));
    const expText = await expRes.text();
    expect(expText).toContain("HN Frontpage");
    expect(expText).toContain('text="Tech"');

    // Subscribe to a mock RSS 2.0 feed with ETag, then verify 304 Not Modified
    const sampleRss = `<rss version="2.0"><channel><title>Self-Host Weekly</title><link>https://sh.example</link>
      <item><guid>post-1</guid><title>SQLite WAL Deep Dive</title><link>https://sh.example/wal</link>
      <description><![CDATA[<h2>Why WAL Rocks</h2><p>Fast concurrent reads!</p><script>alert(1)</script>]]></description></item>
    </channel></rss>`;

    const fakeLookup = async () => [{ address: "93.184.216.34" }];
    let callCount = 0;
    const fakeFetch: typeof fetch = async (_url, init) => {
      callCount += 1;
      const hdrs = init?.headers as Record<string, string> | undefined;
      if (callCount > 1 && hdrs?.["If-None-Match"] === '"etag-v1"') {
        return new Response(null, { status: 304 });
      }
      return new Response(sampleRss, {
        status: 200,
        headers: { "content-type": "application/rss+xml", etag: '"etag-v1"' },
      });
    };

    const sub = await subscribeToFeed({
      userId,
      url: "https://sh.example/rss.xml",
      fetchOptions: { lookup: fakeLookup, fetchImpl: fakeFetch },
    });
    expect(sub.addedItems).toBe(1);

    const syncRes = await fetchAndSyncFeed(sub.feed.id, {
      lookup: fakeLookup,
      fetchImpl: fakeFetch,
    });
    expect(syncRes.status).toBe("not_modified");

    // Convert RSS item -> Markdown Note
    const db = getDb();
    const item = db
      .select()
      .from(rssItems)
      .where(eq(rssItems.feedId, sub.feed.id))
      .get()!;
    expect(item.summaryHtml).not.toContain("<script");

    const saved = saveRssItemToNote(userId, item.id);
    const createdNote = db.select().from(notes).where(eq(notes.id, saved.noteId)).get()!;
    expect(createdNote.title).toBe("SQLite WAL Deep Dive");
    expect(createdNote.sourceUrl).toBe("https://sh.example/wal");
    expect(createdNote.contentMd).toContain("Why WAL Rocks");
  });

  it("supports Notes FTS5 search, [[Wiki-Links]] backlinks, revisions, share links, ZIP export & global search", async () => {
    const n1Res = await createNote(
      makeReq("/api/v1/notes", {
        method: "POST",
        cookie: adminCookie,
        body: {
          title: "Architecture Hub",
          contentMd: "# Architecture\n- [ ] Review [[SQLite WAL Deep Dive]]\n- [x] Ship Phase 3",
          tags: ["architecture", "sqlite"],
        },
      }),
    );
    expect(n1Res.status).toBe(201);
    const n1 = (await n1Res.json()).note;

    // Backlinks check on the RSS-saved note
    const walNote = searchNotesForUser({ userId, query: "SQLite WAL" }).find(
      (n) => n.title === "SQLite WAL Deep Dive",
    )!;
    expect(walNote).toBeTruthy();
    const backlinks = getBacklinksForNote(userId, walNote.title, walNote.id);
    expect(backlinks.some((b) => b.id === n1.id)).toBe(true);

    // Edit note to trigger a revision, then restore it
    await patchNote(
      makeReq(`/api/v1/notes/${n1.id}`, {
        method: "PATCH",
        cookie: adminCookie,
        body: { contentMd: "Completely replaced content" },
      }),
      { params: Promise.resolve({ id: n1.id }) },
    );
    const revsRes = await listRevisions(
      makeReq(`/api/v1/notes/${n1.id}/revisions`, { cookie: adminCookie }),
      { params: Promise.resolve({ id: n1.id }) },
    );
    const revs = (await revsRes.json()).items;
    expect(revs.length).toBeGreaterThanOrEqual(1);

    await restoreRevision(
      makeReq(`/api/v1/notes/${n1.id}/revisions`, {
        method: "POST",
        cookie: adminCookie,
        body: { revisionId: revs[0].id },
      }),
      { params: Promise.resolve({ id: n1.id }) },
    );
    const afterRestore = await (
      await getNote(makeReq(`/api/v1/notes/${n1.id}`, { cookie: adminCookie }), {
        params: Promise.resolve({ id: n1.id }),
      })
    ).json();
    expect(afterRestore.note.contentMd).toContain("Ship Phase 3");

    // Share link
    const shareRes = await shareNote(
      makeReq(`/api/v1/notes/${n1.id}/share`, { method: "POST", cookie: adminCookie }),
      { params: Promise.resolve({ id: n1.id }) },
    );
    expect(shareRes.status).toBe(200);
    expect((await shareRes.json()).shareUrl).toContain("/n/");

    // ZIP export contains YAML frontmatter Markdown files
    const zipBuf = await exportNotesZip(userId);
    const zip = await JSZip.loadAsync(zipBuf);
    const files = Object.keys(zip.files);
    expect(files.some((f) => f.endsWith("Architecture Hub.md"))).toBe(true);
    const mdText = await zip.file("Architecture Hub.md")!.async("string");
    expect(mdText).toContain('title: "Architecture Hub"');
    expect(mdText).toContain("tags:");

    // Global FTS5 search finds hits across Notes and RSS
    const searchRes = globalSearchRoute(
      makeReq("/api/v1/search?q=SQLite", { cookie: adminCookie }),
    );
    const searchData = await searchRes.json();
    expect(searchData.notes.length).toBeGreaterThan(0);
    expect(searchData.rss.length).toBeGreaterThan(0);
  });
});
