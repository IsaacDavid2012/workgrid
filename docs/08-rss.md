# 08 — RSS Feeds Specification

## 1. Core Capabilities
- **Supported Formats:** RSS 2.0, Atom 1.0, and JSON Feed 1.1 (`feedparser` / `fast-xml-parser` with strict entity expansion limits to prevent XML bomb/XXE attacks).
- **Auto-Discovery:** Paste any normal website URL (e.g. `https://example.com/blog`) and the server inspects `<link rel="alternate" type="application/rss+xml|application/atom+xml">` to find feeds automatically.
- **Organization:**
  - **Folders** (e.g. Tech, News, Design, Clients) with per-folder unread counts
  - **All Unread**, **Today**, **Starred**, and per-feed views
  - **OPML 2.0 Import & Export** for instant migration from Feedly, Inoreader, Miniflux, or NetNewsWire.

## 2. Background Fetching & Politeness
- Driven by the in-process `background_jobs` scheduler (`rss.fetch_feed`):
  - Default polling interval: **30 minutes** (configurable per feed: 15m, 30m, 1h, 6h, 24h).
  - Sends `ETag` (`If-None-Match`) and `Last-Modified` (`If-Modified-Since`) headers so `304 Not Modified` responses cost near-zero bandwidth.
  - Exponential backoff on failures (after 10 consecutive errors, pauses feed and displays status badge in UI).
  - Automatic retention pruning (configurable, default keep read unstarred items for 90 days; starred items never pruned).

## 3. Reader Mode & Cross-App Actions
- **Clean Reading View:** Strips tracking pixels, ads, and scripts via strict HTML sanitizer; clean typography with light/dark/sepia reader themes and font-size toggle.
- **Full-Text Fetch (`POST /api/v1/rss/items/:id/fetch-full`):** For summary-only feeds, fetches the article URL on demand and extracts clean readable content (`@mozilla/readability` + `linkedom`), cached in `full_text_html`.
- **Save to Notes:** Converts the article (and source URL) into a Markdown note in your chosen Notes folder.
- **Email Article:** Opens the Mail composer with the article title, link, and clean summary.
- **Keyboard & Phone Navigation:** `j`/`k` next/previous article, `m` toggle read, `s` star, `v` open original URL; swipe left/right on phone PWA to mark read or star.

## 4. Mandatory SSRF & Parser Security
Because RSS fetches user-supplied URLs from the server:
- **Strict SSRF Guard** on every feed fetch, auto-discovery, and full-text fetch:
  - Resolve DNS first and **block all private/internal IP ranges** (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `::1`, `fc00::/7`, `fe80::/10`, Tailscale `100.64.0.0/10`).
  - Allow only `http://` and `https://` ports `80`/`443`; re-check every HTTP redirect hop (max 5 redirects).
  - Cap response size (5 MB max for feeds/articles) and enforce 10s request timeout.
  - Disable XML external entities (XXE) and DTD expansion completely.
