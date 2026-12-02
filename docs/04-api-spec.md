# 04 — REST API Specification

## 1. Conventions
- Base path: `/api/v1` (JSON request/response, UTF-8).
- Pagination: cursor-based (`?limit=50&cursor=<opaque>`), returns `{ items: [...], nextCursor: string | null }`.
- Error shape (consistent everywhere):
  ```json
  { "error": { "code": "VALIDATION_ERROR", "message": "Human-readable detail", "fields": {} } }
  ```
- OpenAPI 3.1 spec auto-generated at `/api/v1/openapi.json` (disabled or auth-gated in production by default).

## 2. Authentication & Scopes
Two auth methods:
1. **Browser/PWA Session**: `HttpOnly`, `Secure`, `SameSite=Lax` cookie + CSRF `Origin` validation on all mutating routes.
2. **Bearer API Keys** (`Authorization: Bearer gs_<token>`): SHA-256 hashed at rest, scoped to specific permissions and optional mailbox IDs:
   - `mail:read`, `mail:write`, `mail:send`
   - `calendar:read`, `calendar:write`
   - `notes:read`, `notes:write`
   - `rss:read`, `rss:write`
   - `files:read`, `files:write`
   - `contacts:read`, `contacts:write`
   - `admin` (domains, users, branding, backups — never implies `mail:read` unless explicitly added)

## 3. Endpoint Summary

### Auth & Account
- `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`
- `POST /api/v1/auth/passkey/register/*`, `POST /api/v1/auth/passkey/login/*`
- `POST /api/v1/auth/totp/setup`, `POST /api/v1/auth/totp/verify`
- `GET/POST/DELETE /api/v1/api-keys`

### Mail
- `GET /api/v1/mailboxes`
- `GET /api/v1/messages?mailboxId=&folder=&status=&q=&cursor=&limit=`
- `GET /api/v1/messages/:id`, `GET /api/v1/threads/:threadId`
- `PATCH /api/v1/messages/:id` (`isRead`, `isStarred`, `folderId`, `status`, `snoozedUntil`)
- `POST /api/v1/messages/bulk` (`mark_read`, `move`, `trash`, `delete`)
- `POST /api/v1/send` (`mailboxId, from, to, cc?, bcc?, subject, text?, html?, inReplyTo?, references?, scheduledAt?, attachments?`) — supports base64 attachments up to 40 MiB JSON or `driveItemIds` / `mountedPaths`!
- `GET/POST/PATCH/DELETE /api/v1/routing-rules`
- `POST /api/inbound` (HMAC-SHA256 signed endpoint for Cloudflare Email Routing Worker)

### Calendar & Booking
- `GET /api/v1/calendar/events?start=&end=&expand=true` (returns expanded recurring occurrences when `expand=true`)
- `POST /api/v1/calendar/events`, `PATCH /api/v1/calendar/events/:id`, `DELETE /api/v1/calendar/events/:id`
- `POST /api/v1/calendar/import` (idempotent `.ics` upload)
- `GET /api/v1/calendar/feed/:token.ics` (read-only subscribable iCalendar feed)
- `GET/POST/PATCH/DELETE /api/v1/booking-types`
- Public: `GET /api/v1/public/book/:slug`, `GET /api/v1/public/book/:slug/slots?date=`, `POST /api/v1/public/book/:slug`

### Notes
- `GET/POST/PATCH/DELETE /api/v1/note-folders`
- `GET /api/v1/notes?folderId=&tag=&q=&pinned=&archived=`
- `POST /api/v1/notes`, `GET/PATCH/DELETE /api/v1/notes/:id`
- `GET /api/v1/notes/:id/revisions`, `POST /api/v1/notes/:id/attachments`
- `POST /api/v1/notes/:id/share`, `DELETE /api/v1/notes/:id/share`
- `GET /api/v1/notes/export?format=zip`

### RSS Feeds
- `GET/POST/PATCH/DELETE /api/v1/rss/folders`
- `GET/POST/PATCH/DELETE /api/v1/rss/feeds` (`POST` supports auto-discovery from site URLs)
- `POST /api/v1/rss/feeds/:id/refresh`
- `POST /api/v1/rss/opml/import`, `GET /api/v1/rss/opml/export`
- `GET /api/v1/rss/items?feedId=&folderId=&unread=&starred=&q=&cursor=`
- `PATCH /api/v1/rss/items/:id` (`isRead`, `isStarred`)
- `POST /api/v1/rss/items/mark-read` (`feedId?`, `folderId?`, `before?`)
- `POST /api/v1/rss/items/:id/fetch-full` (extract full readable article)
- `POST /api/v1/rss/items/:id/save-to-note` (creates a Markdown note in Notes)

### Files & Contacts
- `GET /api/v1/files?parentId=&q=`, `POST /api/v1/files/folders`, `POST /api/v1/files/upload` (chunked resumable), `GET /api/v1/files/:id/content`, `POST /api/v1/files/:id/share`
- `GET /api/v1/files/mounted?path=` (browses optional read-only/RW host-mounted folder when enabled)
- `GET/POST/PATCH/DELETE /api/v1/contacts`, `POST /api/v1/contacts/import`

### Notifications, WebSocket & Admin
- `GET /api/v1/notifications`, `POST /api/v1/notifications/read-all`
- `GET/PATCH /api/v1/notifications/prefs` (8 AM digest time, `2h/30m/5m` reminders, new mail push)
- `POST/DELETE /api/v1/push/subscriptions`, `GET /api/v1/push/vapid-public-key`
- `WS /api/ws` (authenticated live push for new mail, unread counters, notifications)
- `GET/PATCH /api/v1/admin/branding`, `GET/POST /api/v1/admin/backups`, `POST /api/v1/admin/backups/:id/restore`

## 4. Rate Limiting
- Login / passkey / TOTP: 10 req/min per IP + lockout backoff.
- Public booking submission: 5 req/min per IP + optional Turnstile/altcha challenge.
- General authenticated API: 300 req/min per user/key.
- Outbound `/api/v1/send`: configurable per-mailbox hourly cap.
