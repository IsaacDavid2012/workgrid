# 02 — Architecture (Single-Container All-in-One)

## 1. Design Goal
Everything runs inside **one Docker container** (`workgrid:latest`) with **one mounted data volume** (`/data`). No external Redis, no external message broker, and no separate database container required by default (while still allowing PostgreSQL and S3 via environment variables for larger deployments).

## 2. Recommended Tech Stack
| Layer | Choice | Rationale |
| --- | --- | --- |
| Runtime | **Node.js 22 LTS** + **TypeScript 5 (strict)** | Single language across frontend, API, workers, and MIME/RSS/ICS parsers |
| Web + API Framework | **Next.js 16 (App Router)** OR **SvelteKit + Fastify** *(Recommended: Next.js App Router + custom Node HTTP server `server.ts`)* | One build, SSR + PWA + REST API + WebSocket in one Node process |
| Database | **SQLite (`better-sqlite3`, WAL mode)** default; **PostgreSQL (`pg`)** optional via `DATABASE_URL` | Zero-config single-container default; clean Drizzle ORM abstraction |
| Full-Text Search | **SQLite FTS5** (Postgres: `tsvector` + `pg_trgm`) | Fast sub-300ms search across Mail, Notes, and RSS without Meilisearch/Elastic |
| Background Jobs & Cron | **In-process DB-backed job queue + scheduler** (`jobs` table) | Survives container restarts (unlike in-memory queues); no Redis needed |
| Real-time Updates | **Built-in WebSocket server (`/api/ws`)** | Instant inbox updates, unread badges, and in-app notifications |
| File Storage | **Local filesystem (`/data/blobs`)** behind a `StorageAdapter` interface (S3/R2/B2 optional) + optional read-only/RW host mount (`/data/mounted`) | Simple backups; allows attaching server files without double-uploading |
| Mail Inbound | **Built-in `smtp-server` (port 25, optional)** + **HMAC-signed `POST /api/inbound`** | Works both on public VPS (port 25) and behind Cloudflare Tunnel / NAT |
| Mail Outbound | **`nodemailer` (SMTP relay)** + **Resend / SES HTTP adapters** | High deliverability out of the box |
| Auth & Crypto | **Argon2id**, **WebAuthn Passkeys (`@simplewebauthn`)**, **TOTP**, **AES-256-GCM** | Modern security without third-party auth SaaS |
| Push Notifications | **Web Push (`web-push`, VAPID)** | Native phone/desktop notifications on PWA without external brokers |

## 3. Single-Container Process Architecture
```mermaid
flowchart TB
  Client["Web Browser / Phone PWA (HTTPS)"] --> Proxy["Reverse Proxy / Cloudflare Tunnel"]
  Proxy --> Server["WorkGrid Container (Single Node 22 Process)"]
  CFWorker["Optional Cloudflare Email Relay Worker"] -->|"HMAC POST /api/inbound"| Server
  SMTPNet["Internet MX (Port 25, optional)"] --> Server

  subgraph Container["Single Docker Container: WorkGrid"]
    Server --> HTTP["HTTP/Web UI + REST API + WebSocket (/api/ws)"]
    Server --> SMTP["Optional SMTP Listener (:25)"]
    Server --> Worker["In-Process Worker & Cron Scheduler"]
    HTTP --> Modules["Domain Modules: auth | mail | calendar | booking | notes | rss | files | contacts | notify"]
    Worker --> Modules
    Modules --> DB[("SQLite WAL (/data/workgrid.db)\nor external PostgreSQL")]
    Modules --> Blobs["Local Blobs (/data/blobs)\nor S3 / B2 / R2"]
    Modules --> Mounted["Optional Host Folder (/mnt/host)"]
  end

  Worker --> OutMail["SMTP Relay / Resend / SES"]
  Worker --> Feeds["External RSS/Atom Feeds (SSRF-guarded)"]
  Worker --> WebPush["Browser Push Services (VAPID)"]
```

## 4. Internal Module Boundaries
Every feature lives under `src/modules/<name>/` with a clear service API and Drizzle schema slice:
- `auth` — users, sessions, passkeys, TOTP, API keys, rate limiting, audit log
- `branding` — app name, logo, colors, custom domain settings (`workgrid.yaml` + DB overrides)
- `mail` — domains, mailboxes, aliases, inbound pipeline, outbound jobs, threads, routing rules, spam engine
- `calendar` — events, RRULE expansion, overrides, `.ics` import/export, invites
- `booking` — public availability pages, slot calculation, booking confirmation
- `notes` — folders, markdown notes, tags, backlinks, revisions, share links
- `rss` — feed subscriptions, folders, fetcher/parser, readability extractor, items, OPML
- `files` — managed Drive items, resumable uploads, share links, optional mounted host paths
- `contacts` — contact book, auto-harvest from mail, blocking, vCard/CSV import
- `notifications` — Web Push subscriptions, in-app feed, daily 8:00 AM digest, 2h/30m/5m event reminders
- `backups` — scheduled full DB + metadata snapshot exports and restore

## 5. Persistent Job Queue (Crash-Safe)
Unlike purely in-memory queues that drop jobs on container restart, all async work is stored in a `background_jobs` table (`id, type, payload, status, run_at, attempts, max_attempts, last_error`):
- `mail.parse_inbound` — parse raw MIME, extract attachments, spam check, index FTS5, push WS/WebPush
- `mail.send_outbound` — deliver via SMTP/Resend/SES with exponential backoff
- `rss.fetch_feed` — poll feeds on staggered intervals (ETag / `If-Modified-Since` caching)
- `notify.event_reminder` & `notify.daily_digest` — evaluated every 30s by the scheduler
- `backup.run` & `cleanup.retention` — daily scheduled maintenance

## 6. Configuration & White-Label Branding
- **Secrets & infrastructure** via `.env` (`APP_URL`, `SESSION_SECRET`, `ENCRYPTION_KEY`, `SMTP_URL`, `RESEND_API_KEY`, `INBOUND_WEBHOOK_SECRET`, `VAPID_*`, optional `DATABASE_URL`).
- **Branding** configurable via **Admin → Branding** (and seedable via `/data/branding.json` or env vars `BRAND_NAME`, `BRAND_ACCENT_COLOR`):
  - App name, tagline, light/dark logos, favicon/PWA icons, primary accent color, custom login screen text.
  - Zero license checks, zero external phone-home.
