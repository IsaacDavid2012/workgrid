# 01 — Product Requirements

## 1. Vision
**WorkGrid** is an all-in-one, self-hosted workspace for **Web and Phone** that combines **Mail, Calendar, Booking, Files, Contacts, Notes, and RSS Feeds** inside **one Docker container**. Anyone can deploy it in minutes, customize the branding freely, and own 100% of their data.

## 2. Target Users
| Persona | Core Need |
| --- | --- |
| Solo self-hoster / creator | Custom-domain email, calendar, notes, and RSS in one fast app without Google or SaaS fees |
| Freelancer / small studio | White-label booking pages, client file sharing, clean multi-domain mailboxes |
| Privacy-conscious teams | Data on own disk, zero telemetry, full backup/export, optional Postgres/S3 scaling |

## 3. Product Principles
1. **One container, zero fuss:** `docker compose up -d` starts everything (UI, API, scheduler, SQLite, local files).
2. **Web & Phone first-class:** Responsive web UI + installable PWA with Web Push notifications from day one; API-ready for native iOS/Android apps.
3. **Zero paywalled basics:** Branding (name, logo, colors), multi-user accounts, shared inboxes, and forwarding rules are built-in features, never license-locked.
4. **Open standards & portability:** iCalendar (`.ics`), vCard (`.vcf`), OPML, Markdown (`.md`), JMAP/CalDAV/CardDAV (v2), and full JSON/ZIP export.
5. **Security by default:** Hardened headers, sandboxed email HTML rendering, Argon2id + passkeys + TOTP, strict SSRF protection on RSS/webhooks.

## 4. v1 Feature Scope

### 4.1 Mail
- Custom domains, personal & shared mailboxes, aliases, masked addresses, catch-all routing.
- Inbound: built-in SMTP listener (port 25) **and/or** HMAC-signed HTTP relay (e.g. Cloudflare Email Routing Worker).
- Outbound: SMTP relay (Resend, Postmark, SES, Postfix) **and/or** native Resend/SES API adapters.
- Threaded inbox, custom folders, labels, full-text search, drafts, scheduled send, undo-send (5–30s), read receipts, templates, signatures, out-of-office.
- Routing rules (store, folder, forward, reject, newsletter/promotions sorting).
- Spam scoring (SPF/DKIM/DMARC verification + content rules) and DNS health checker.

### 4.2 Calendar & Booking
- Day / Week / Month / Agenda views, recurring events (`RRULE`), time zones, `.ics` email invitations & RSVPs.
- `.ics` import (Google Calendar compatible, idempotent by UID) & subscribable read-only `.ics` feed.
- Public booking pages (`/book/<user>/<slug>`) with availability windows, buffer times, daily caps, and confirmation `.ics` emails.

### 4.3 Notes
- Markdown editor (live preview, code blocks, tables, checklists, slash commands).
- Nested folders, tags, pinned notes, backlinks (`[[Note Title]]`), file/image attachments, version history.
- Full-text search across titles, body, and tags; export as `.md` / `.zip`; optional read-only public share links.

### 4.4 RSS Feeds
- Subscribe to RSS 2.0, Atom, and JSON Feed URLs (with auto-discovery from website URLs).
- Folders/categories, OPML import & export, unread/read, star/bookmark, mark-all-read.
- Reader mode (optional full-article readability extraction with strict HTML sanitization).
- Cross-app actions: **Save article to Notes** (as clean Markdown) and **Share via Email**.

### 4.5 Files & Contacts
- File manager with folders, resumable uploads, quota settings, public share links (with optional expiry & password), and an **Email Attachments** virtual view.
- Optional **read-only or read-write local host folder mount** (e.g. mounting `/jarvis/projects` so self-hosters can attach or share server files without double-uploading).
- Contacts auto-collected from email, manual editing, blocking, and vCard/Google CSV import & export.

### 4.6 Notifications (Built-in — No Matrix Required)
- In-app notification center + **Web Push (VAPID)** for phone & desktop browsers (works when browser is closed on Android/desktop and installed iOS 16.4+ PWAs).
- **Daily 8:00 AM Digest** (configurable time & timezone): today's calendar events + unread email count/list.
- **Event Proximity Reminders**: configurable per user/event (default **2 hours**, **30 minutes**, and **5 minutes** before timed events).

### 4.7 Platform & Admin
- White-label Branding settings (app name, logo, favicon, accent color).
- User & role management, scoped REST API keys, webhooks, audit logs, scheduled backups & one-click restore.

## 5. v2 / Future Scope
- Native iOS/Android apps (Capacitor or React Native with APNs/FCM push).
- JMAP, CalDAV, and CardDAV server endpoints for Apple Mail / Thunderbird / Thunderbird Mobile.
- Optional Bring-Your-Own-Key AI Assistant & MCP server (`/mcp`).
- End-to-end encrypted Notes vault.

## 6. Non-Goals (v1)
- Hosted multi-tenant SaaS billing infrastructure.
- Real-time multiplayer Google Docs editing or video conferencing.
- Acting as a raw outbound MX MTA (users send via SMTP relay or Resend/SES for high deliverability).

## 7. Success Criteria
- Fresh `docker compose up -d` to first admin login in **< 2 minutes**; first received email in **< 15 minutes**.
- Search across 100,000 emails + 10,000 notes + 50,000 RSS articles returns in **< 300 ms**.
- Idle RAM usage **< 300 MB** in a single container.
- Zero critical/high findings on OWASP Top 10, HTML XSS, and SSRF test suites before public release.
