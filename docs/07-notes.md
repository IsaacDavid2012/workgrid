# 07 — Notes Feature Specification

## 1. Core Capabilities
- **Plain Markdown First:** Stored as clean UTF-8 Markdown (`content_md`) with GitHub Flavored Markdown support (headings, tables, fenced code blocks with syntax highlighting, callouts, interactive `- [ ]` task checklists).
- **Rich + Raw Modes:** Distraction-free live-preview editor (e.g. TipTap or CodeMirror 6 + Markdown preview toggle) with instant autosave (500ms debounce) and offline draft cache in IndexedDB on phone/web.
- **Organization:**
  - Nested **Folders** (`note_folders`)
  - Color-coded **Tags** (`#project`, `#client`, `#reading`)
  - **Pinned** notes, **Favorites**, **Archive**, and **30-day Trash**
  - **Wiki-links (`[[Note Title]]`)** with autocomplete and an automatic "Linked Mentions / Backlinks" panel at the bottom of each note.

## 2. Attachments, Versions & Sharing
- **Attachments:** Paste or drag-drop images, PDFs, or files directly into a note (stored under `/data/blobs/notes/<note_id>/<att_id>`).
- **Version History (`note_revisions`):** Automatic snapshot every 10 minutes of active editing or before major changes (keeps last 50 revisions per note) with side-by-side diff and one-click restore.
- **Public Share Links (opt-in):** Generate a read-only link (`/n/<share_token>`) with optional expiry date; rendered safely with sanitized HTML and your custom brand header.

## 3. Cross-App Integrations (Key Product Differentiator)
- **Email → Note:** One-click **"Save email to Notes"** creates a Markdown note with sender, date, subject, body, and linked attachments.
- **RSS → Note:** One-click **"Save article to Notes"** converts an RSS article (or its fetched full text) into clean Markdown with `source_url` metadata.
- **Note → Email:** One-click **"Send as Email"** opens the mail composer pre-filled with the note's title as Subject and rendered HTML/Markdown as Body.
- **Global Search (`⌘K`):** Full-text SQLite FTS5 search finds matching notes alongside emails and RSS articles in <100ms.

## 4. Import & Export
- **Import:** Upload individual `.md` files or a `.zip` vault (Obsidian / Notion Markdown export), preserving folder structure.
- **Export:** Download any single note as `.md` or `.pdf`, or export your entire Notes library as a clean `.zip` of `.md` files with YAML frontmatter (`title`, `tags`, `created_at`, `source_url`).
