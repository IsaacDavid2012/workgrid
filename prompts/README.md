# Build Prompts

Run these prompts **in order** inside a fresh coding session pointing at `/jarvis/ccsecosys/gsystem`. Each prompt references the exact specification documents in `docs/` and includes concrete exit-gate tests so every phase is production-grade before moving on.

| Step | Prompt File | Builds |
| --- | --- | --- |
| 0 | [00-foundation-auth-branding.md](00-foundation-auth-branding.md) | Single-container Next.js + Node server, SQLite WAL, job queue, Auth (Argon2id/Passkeys/TOTP/API keys), `/setup`, White-Label Branding, Dockerfile |
| 1 | [01-mail-core.md](01-mail-core.md) | Inbound SMTP + HMAC relay + companion CF Worker, Outbound SMTP/Resend, threading, routing/catch-all, FTS5 search, sandboxed HTML viewer |
| 2 | [02-calendar-booking-notifications.md](02-calendar-booking-notifications.md) | Calendar + RRULE + `.ics` import/feed, Public Booking pages, Web Push (VAPID), 8:00 AM daily digest, 2h/30m/5m event reminders |
| 3 | [03-notes-and-rss.md](03-notes-and-rss.md) | Markdown Notes (folders, tags, checklists, backlinks, revisions, attachments) + RSS/Atom/JSON reader (SSRF-guarded, OPML, full-text, Save-to-Notes) |
| 4 | [04-files-contacts-pwa-hardening.md](04-files-contacts-pwa-hardening.md) | Files (resumable uploads, share links, optional `MOUNTED_DIR`), Contacts, mobile PWA polish, security & backup/restore test suite |

## Tip Before Starting Step 0
Product name is locked in as **WorkGrid**.
