# 15 — Build Roadmap & Release Checklist

## Phase 0 — Foundation & Brand (Week 1)
- Finalize domain (`workgrid.*`) and license (e.g. MIT / Apache-2.0 / commercial source-available).
- Scaffold single-container TypeScript repo (Next.js App Router + custom `server.ts` + Drizzle SQLite WAL + `background_jobs` worker + Dockerfile).
- Implement **Auth** (Argon2id, sessions, Passkeys, TOTP, API keys), **Setup Wizard**, and **White-Label Branding** (dynamic PWA manifest + theme tokens).
- **Exit Gate:** `docker compose up -d` boots in <5s, `/setup` works, login/passkey/TOTP & branding changes work, security headers & CSRF tests pass.

## Phase 1 — Mail Core (Weeks 2–3)
- Inbound (`POST /api/inbound` HMAC relay + optional port 25 `smtp-server` + companion Cloudflare relay Worker).
- Outbound (`SMTP_URL` + Resend/SES adapters, undo-send, scheduled send).
- Domains, mailboxes, aliases, masked addresses, catch-all & routing rules, threading, FTS5 search, sandboxed HTML viewer, spam scoring, DNS checker.
- **Exit Gate:** Send & receive real mail on a custom domain, XSS fuzz tests pass on email viewer, search <300ms.

## Phase 2 — Calendar, Booking & Notifications (Weeks 4–5)
- Calendar UI (Agenda/Day/Week/Month), `RRULE` recurrence engine, `.ics` import/export & invites, public `/book/<slug>` pages.
- Built-in **Web Push (VAPID)**, **Daily 8:00 AM Digest** (events + unread mail), and **2h / 30m / 5m event reminders**.
- **Exit Gate:** Import 170+ Google Calendar `.ics` events cleanly, receive Web Push reminder on Android & iOS PWA, book a slot as an external guest.

## Phase 3 — Notes & RSS Feeds (Weeks 6–7)
- **Notes:** Markdown editor, folders, tags, checklists, attachments, wiki-links/backlinks, revision history, `.zip` export, Email→Note & Note→Email.
- **RSS Feeds:** RSS/Atom/JSON parser with strict SSRF guard, auto-discovery, folders, OPML import/export, reader mode + full-text extraction, RSS→Note.
- **Exit Gate:** SSRF test suite blocks all private/internal IPs and redirect tricks; OPML import of 100 feeds polls cleanly with ETag caching.

## Phase 4 — Files, Contacts, Mobile PWA Polish & Hardening (Week 8)
- Files (chunked resumable uploads, share links with expiry/password, optional `MOUNTED_DIR` host folder attach), Contacts + vCard/CSV import.
- Mobile PWA polish (bottom tab bar, swipe actions, offline cache, app badge).
- Automated backup/restore tests, security audit (OWASP checklist, XSS/SSRF/CSRF/path-traversal), public docs site, GHCR `amd64`/`arm64` release pipeline.
- **Exit Gate:** Clean-machine install from docs takes <15 min; backup → wipe → restore passes 100%.

## Phase 5 — v2 Expansion (Post-Launch)
- Native iOS/Android app wrapper (Capacitor/Expo) with APNs/FCM push.
- JMAP + CalDAV/CardDAV endpoints for third-party desktop/mobile clients.
- Optional Bring-Your-Own-Key AI Assistant & MCP server.
