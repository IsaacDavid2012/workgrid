# Prompt 03 — Notes & RSS Feeds

Copy and paste into your coding agent after Phase 2 passes:

```text
Read docs/03-data-model.md, docs/04-api-spec.md, docs/07-notes.md, docs/08-rss.md, and docs/13-security.md.
Implement Phase 3 (Notes & RSS Feeds) inside `/jarvis/ccsecosys/gsystem`:

1. Add Drizzle schema + migrations for `note_folders`, `notes`, `note_tags`, `note_tag_links`, `note_revisions`, `note_attachments`, `notes_fts`, `rss_folders`, `rss_feeds`, `rss_items`, and `rss_items_fts`.
2. Build a shared hardened `safeFetch(url)` helper (SSRF guard) before implementing RSS:
   - Resolve DNS first and block all private/loopback/link-local/metadata/Tailscale IPv4 & IPv6 ranges on the initial request AND every redirect hop (max 5).
   - Restrict to http/https on ports 80/443, 10s timeout, 5 MB body cap.
3. Implement Notes:
   - Markdown editor (GFM, tables, syntax-highlighted code blocks, interactive `- [ ]` checklists) with 500ms autosave + IndexedDB offline draft recovery.
   - Nested folders, color tags, pinning, `[[Wiki-Links]]` with backlinks panel, drag-drop attachments, automatic revision history with diff/restore, opt-in public share links (`/n/<token>`), and `.md`/`.zip` import & export.
   - Cross-app actions: "Save Email to Notes" and "Send Note as Email".
4. Implement RSS Feeds:
   - Subscribe by feed URL OR website URL (HTML `<link rel="alternate">` auto-discovery).
   - Support RSS 2.0, Atom 1.0, and JSON Feed 1.1 with XXE/DTD disabled.
   - Background `rss.fetch_feed` scheduler using `ETag`/`If-Modified-Since` caching, exponential backoff on errors, and configurable retention pruning.
   - OPML 2.0 import & export.
   - Clean reader view (Light/Dark/Sepia + font size), on-demand full-text readability extraction (`@mozilla/readability` + strict HTML sanitization), keyboard (`j`/`k`/`m`/`s`) & mobile swipe controls, and one-click **"Save to Notes"** + **"Share via Email"**.
5. Wire Notes and RSS into the global `Cmd/Ctrl+K` FTS5 search palette.
6. Write automated tests covering SSRF IP/redirect blocking, XXE/XML bomb rejection, OPML import/export, RSS->Notes conversion, and Notes FTS5 search.
```
