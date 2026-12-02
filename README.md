# WorkGrid

A self-hosted, single-container personal and small-team workspace for **Web and Phone**:
**Mail, Calendar, Booking, Files, Contacts, Notes, and RSS Feeds** — packaged in **one Docker container**, with built-in notifications, strong security, and zero licensing paywalls.

## Status

Planning phase complete. All architecture, product, security, deployment specs, and build prompts are organized below.

## Document Map

| # | File | Purpose |
| --- | --- | --- |
| 01 | [docs/01-product-requirements.md](docs/01-product-requirements.md) | Vision, target users, full v1 feature scope, non-goals, risks |
| 02 | [docs/02-architecture.md](docs/02-architecture.md) | Single-container architecture, tech stack, internal modules, config |
| 03 | [docs/03-data-model.md](docs/03-data-model.md) | SQLite/PostgreSQL schema, indexes, FTS5 search, file storage layout |
| 04 | [docs/04-api-spec.md](docs/04-api-spec.md) | REST API, auth, scoped keys, rate limits, webhooks, error format |
| 05 | [docs/05-mail.md](docs/05-mail.md) | Inbound SMTP/relay, outbound delivery, threading, search, spam, DKIM |
| 06 | [docs/06-calendar-booking.md](docs/06-calendar-booking.md) | Events, RRULE recurrence, `.ics` import/export, public booking pages |
| 07 | [docs/07-notes.md](docs/07-notes.md) | Markdown notes, folders, tags, checklists, attachments, wiki-links |
| 08 | [docs/08-rss.md](docs/08-rss.md) | RSS/Atom/JSON feeds, OPML, full-text reader, Save-to-Notes, Email digest |
| 09 | [docs/09-files-contacts.md](docs/09-files-contacts.md) | Local disk / S3 files, share links, direct host-folder mounting, contacts |
| 10 | [docs/10-web-ui.md](docs/10-web-ui.md) | Responsive web layout, keyboard shortcuts, design tokens, white-label branding |
| 11 | [docs/11-mobile.md](docs/11-mobile.md) | Phone experience: installable PWA (v1) + Capacitor/React Native wrapper (v2) |
| 12 | [docs/12-notifications.md](docs/12-notifications.md) | Built-in Web Push, daily 8:00 AM digest, 2h/30m/5m event reminders |
| 13 | [docs/13-security.md](docs/13-security.md) | Threat model, auth, passkeys/TOTP, HTML sanitization, SSRF/CSRF, backups |
| 14 | [docs/14-deployment.md](docs/14-deployment.md) | One-command Docker Compose, reverse proxy/tunnel, DNS setup, upgrades |
| 15 | [docs/15-roadmap.md](docs/15-roadmap.md) | Phased build plan, milestones, verification & launch checklist |
| P | [prompts/README.md](prompts/README.md) | Step-by-step AI build prompts to implement each phase cleanly |

## Core Product Rules

- **100% original code:** Written from scratch under open standards (no copied AGPL code).
- **One Docker container:** Web UI, REST API, background scheduler/worker, SQLite database, and local file storage all run in one container by default.
- **No Matrix or external chat bots required:** All alerts, digests, and reminders are native to the web & phone app.
- **Own your brand:** App name, logo, favicon, and theme colors are plain configuration (`workgrid.yaml` + Admin UI) with zero paywalls.
