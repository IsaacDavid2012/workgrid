import { XMLParser } from "fast-xml-parser";

export interface ParsedFeedItem {
  guid: string;
  url: string;
  title: string;
  author: string;
  summaryHtml: string;
  contentHtml: string;
  imageUrl: string | null;
  publishedAt: number;
}

export interface ParsedFeed {
  title: string;
  siteUrl: string;
  items: ParsedFeedItem[];
}

export interface OpmlEntry {
  title: string;
  feedUrl: string;
  siteUrl: string;
  folderName: string | null;
}

const FORBIDDEN_XML_RE = /<!\s*(?:DOCTYPE|ENTITY)\b/i;

/**
 * Rejects DTD and ENTITY declarations to eliminate XXE and Billion Laughs XML bombs.
 */
export function assertSafeXml(xmlText: string): void {
  if (FORBIDDEN_XML_RE.test(xmlText)) {
    throw new Error("XML DTD/ENTITY declarations are forbidden for security");
  }
}

function createSafeXmlParser(): XMLParser {
  return new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    processEntities: false, // Never expand XML entities
    allowBooleanAttributes: true,
    trimValues: true,
    parseTagValue: false,
  });
}

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function textVal(v: unknown): string {
  if (typeof v === "string") return v.trim();
  if (typeof v === "number") return String(v);
  if (v && typeof v === "object" && "#text" in v) {
    return String((v as { "#text": unknown })["#text"] ?? "").trim();
  }
  return "";
}

function parseDateMs(raw: unknown): number {
  const s = textVal(raw);
  if (!s) return Date.now();
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : Date.now();
}

function safeHttpUrl(raw: string | null | undefined, maxLen = 1000): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return u.toString().slice(0, maxLen);
  } catch {
    return "";
  }
}

export function parseFeedDocument(rawText: string, fallbackUrl: string): ParsedFeed {
  const trimmed = rawText.trim();

  // 1. JSON Feed 1.1
  if (trimmed.startsWith("{")) {
    const json = JSON.parse(trimmed) as {
      version?: string;
      title?: string;
      home_page_url?: string;
      items?: Array<{
        id?: string;
        url?: string;
        title?: string;
        content_html?: string;
        content_text?: string;
        summary?: string;
        image?: string;
        date_published?: string;
        authors?: Array<{ name?: string }>;
        author?: { name?: string };
      }>;
    };
    if (!json.version?.includes("jsonfeed.org") && !Array.isArray(json.items)) {
      throw new Error("Unrecognized JSON feed format");
    }

    const items: ParsedFeedItem[] = (json.items ?? []).slice(0, 200).map((it, idx) => {
      const url = safeHttpUrl(it.url);
      const guid = it.id || url || `${fallbackUrl}#${idx}`;
      return {
        guid: String(guid).slice(0, 500),
        url,
        title: (it.title || "(Untitled)").slice(0, 500),
        author: (it.authors?.[0]?.name || it.author?.name || "").slice(0, 200),
        summaryHtml: it.summary || it.content_text || "",
        contentHtml: it.content_html || it.content_text || it.summary || "",
        imageUrl: safeHttpUrl(it.image) || null,
        publishedAt: parseDateMs(it.date_published),
      };
    });

    return {
      title: (json.title || fallbackUrl).slice(0, 200),
      siteUrl: safeHttpUrl(json.home_page_url, 500),
      items,
    };
  }

  // 2. XML: RSS 2.0 or Atom 1.0
  assertSafeXml(trimmed);
  const parser = createSafeXmlParser();
  const doc = parser.parse(trimmed) as Record<string, unknown>;

  // RSS 2.0 (<rss><channel>...)
  const rss = doc.rss as { channel?: Record<string, unknown> } | undefined;
  if (rss?.channel) {
    const ch = rss.channel;
    const rawItems = asArray(ch.item as Record<string, unknown> | Record<string, unknown>[]);
    const items: ParsedFeedItem[] = rawItems.slice(0, 200).map((it, idx) => {
      const url = safeHttpUrl(textVal(it.link));
      const guid = textVal(it.guid) || url || `${fallbackUrl}#${idx}`;
      const contentEncoded = textVal(it["content:encoded"]);
      const desc = textVal(it.description);
      const enclosure = it.enclosure as { "@_url"?: string; "@_type"?: string } | undefined;
      const imageUrl =
        enclosure?.["@_url"] && enclosure["@_type"]?.startsWith("image/")
          ? safeHttpUrl(enclosure["@_url"]) || null
          : null;

      return {
        guid: guid.slice(0, 500),
        url,
        title: (textVal(it.title) || "(Untitled)").slice(0, 500),
        author: (textVal(it["dc:creator"]) || textVal(it.author)).slice(0, 200),
        summaryHtml: desc,
        contentHtml: contentEncoded || desc,
        imageUrl,
        publishedAt: parseDateMs(it.pubDate || it["dc:date"]),
      };
    });

    return {
      title: (textVal(ch.title) || fallbackUrl).slice(0, 200),
      siteUrl: safeHttpUrl(textVal(ch.link), 500),
      items,
    };
  }

  // Atom 1.0 (<feed><entry>...)
  const feed = doc.feed as Record<string, unknown> | undefined;
  if (feed) {
    const feedLinks = asArray(feed.link as Record<string, unknown> | Record<string, unknown>[]);
    const altSite =
      feedLinks.find((l) => l["@_rel"] === "alternate" || !l["@_rel"])?.["@_href"] || "";
    const rawEntries = asArray(feed.entry as Record<string, unknown> | Record<string, unknown>[]);

    const items: ParsedFeedItem[] = rawEntries.slice(0, 200).map((en, idx) => {
      const links = asArray(en.link as Record<string, unknown> | Record<string, unknown>[]);
      const alt = links.find((l) => l["@_rel"] === "alternate" || !l["@_rel"]);
      const url = safeHttpUrl(textVal(alt?.["@_href"] ?? alt));
      const guid = textVal(en.id) || url || `${fallbackUrl}#${idx}`;
      const authorObj = en.author as { name?: unknown } | undefined;
      const summary = textVal(en.summary);
      const content = textVal(en.content);

      return {
        guid: guid.slice(0, 500),
        url,
        title: (textVal(en.title) || "(Untitled)").slice(0, 500),
        author: textVal(authorObj?.name ?? en.author).slice(0, 200),
        summaryHtml: summary,
        contentHtml: content || summary,
        imageUrl: null,
        publishedAt: parseDateMs(en.published || en.updated),
      };
    });

    return {
      title: (textVal(feed.title) || fallbackUrl).slice(0, 200),
      siteUrl: textVal(altSite).slice(0, 500),
      items,
    };
  }

  throw new Error("Document is not a valid RSS 2.0, Atom 1.0, or JSON Feed");
}

/**
 * Discovers RSS/Atom/JSON feed URLs from an HTML page's <link rel="alternate"> tags.
 */
export function discoverFeedUrls(html: string, baseUrl: string): string[] {
  const discovered: string[] = [];
  const linkTagRe = /<link\b[^>]*>/gi;
  const tags = html.match(linkTagRe) ?? [];

  for (const tag of tags) {
    const relMatch = tag.match(/\brel\s*=\s*["']?([^"'\s>]+)/i);
    const typeMatch = tag.match(/\btype\s*=\s*["']([^"']+)["']/i);
    const hrefMatch = tag.match(/\bhref\s*=\s*["']([^"']+)["']/i);
    if (!relMatch || !typeMatch || !hrefMatch) continue;

    const rel = relMatch[1]!.toLowerCase();
    const type = typeMatch[1]!.toLowerCase();
    if (
      rel === "alternate" &&
      (type.includes("rss+xml") || type.includes("atom+xml") || type.includes("feed+json"))
    ) {
      try {
        discovered.push(new URL(hrefMatch[1]!, baseUrl).toString());
      } catch {
        // ignore malformed href
      }
    }
  }
  return Array.from(new Set(discovered));
}

export function parseOpml(xmlText: string): OpmlEntry[] {
  assertSafeXml(xmlText);
  const parser = createSafeXmlParser();
  const doc = parser.parse(xmlText) as {
    opml?: { body?: { outline?: unknown } };
  };

  const results: OpmlEntry[] = [];

  function walk(node: unknown, currentFolder: string | null) {
    for (const item of asArray(node as Record<string, unknown> | Record<string, unknown>[])) {
      if (!item || typeof item !== "object") continue;
      const xmlUrl = textVal(item["@_xmlUrl"] || item["@_xmlurl"]);
      const title = textVal(item["@_title"] || item["@_text"]);
      const htmlUrl = textVal(item["@_htmlUrl"] || item["@_htmlurl"]);

      if (xmlUrl) {
        results.push({
          title: title || xmlUrl,
          feedUrl: xmlUrl,
          siteUrl: htmlUrl,
          folderName: currentFolder,
        });
      } else if (item.outline) {
        walk(item.outline, title || currentFolder);
      }
    }
  }

  walk(doc.opml?.body?.outline, null);
  return results;
}

function escapeXmlAttr(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function serializeOpml(
  folders: Array<{ id: string; name: string }>,
  feeds: Array<{ title: string; feedUrl: string; siteUrl: string; folderId: string | null }>,
): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    "  <head>",
    "    <title>WorkGrid RSS Subscriptions</title>",
    "  </head>",
    "  <body>",
  ];

  const byFolder = new Map<string | null, typeof feeds>();
  for (const f of feeds) {
    const arr = byFolder.get(f.folderId) ?? [];
    arr.push(f);
    byFolder.set(f.folderId, arr);
  }

  for (const folder of folders) {
    const folderFeeds = byFolder.get(folder.id) ?? [];
    if (folderFeeds.length === 0) continue;
    lines.push(
      `    <outline text="${escapeXmlAttr(folder.name)}" title="${escapeXmlAttr(folder.name)}">`,
    );
    for (const feed of folderFeeds) {
      lines.push(
        `      <outline type="rss" text="${escapeXmlAttr(feed.title)}" title="${escapeXmlAttr(
          feed.title,
        )}" xmlUrl="${escapeXmlAttr(feed.feedUrl)}" htmlUrl="${escapeXmlAttr(feed.siteUrl)}"/>`,
      );
    }
    lines.push("    </outline>");
  }

  for (const feed of byFolder.get(null) ?? []) {
    lines.push(
      `    <outline type="rss" text="${escapeXmlAttr(feed.title)}" title="${escapeXmlAttr(
        feed.title,
      )}" xmlUrl="${escapeXmlAttr(feed.feedUrl)}" htmlUrl="${escapeXmlAttr(feed.siteUrl)}"/>`,
    );
  }

  lines.push("  </body>", "</opml>", "");
  return lines.join("\n");
}
