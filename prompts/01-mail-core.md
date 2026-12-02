# Prompt 01 — Mail Core (Inbound, Outbound, Search, Routing & Security)

Copy and paste into your coding agent after Phase 0 passes:

```text
Read docs/03-data-model.md, docs/04-api-spec.md, docs/05-mail.md, and docs/13-security.md.
Implement Phase 1 (Mail Core) inside `/jarvis/ccsecosys/gsystem`:

1. Add Drizzle schema + migrations for `domains`, `mailboxes`, `mailbox_members`, `mailbox_aliases`, `folders`, `messages`, `message_attachments`, `routing_rules`, and `messages_fts` (SQLite FTS5 synced via triggers).
2. Implement Inbound Mail (both modes):
   - Optional built-in `smtp-server` on `SMTP_INBOUND_PORT` (default 25, `0` disables) with STARTTLS support and size cap.
   - `POST /api/inbound` authenticated by constant-time HMAC-SHA256 (`INBOUND_WEBHOOK_SECRET`, 5-minute replay window), plus an MIT-licensed companion Cloudflare Email Routing Worker in `deploy/cf-email-relay/`.
   - Persist raw `.eml` to `/data/blobs/raw-mail/...` and enqueue `mail.parse_inbound` in `background_jobs`.
3. Implement MIME parsing (`postal-mime`), 3-phase routing resolution (block rules -> exact mailbox/alias/masked -> domain catch-all/forward), threading (`In-Reply-To`/`References`/Subject), spam & SPF/DKIM/DMARC scoring (`mailauth`), auto-contact harvesting, and live WebSocket push.
4. Implement Outbound Mail:
   - Adapters for `SMTP_URL` (`nodemailer`) and native Resend/SES HTTP APIs.
   - `POST /api/v1/send` (supports base64 attachments up to 40 MiB JSON, undo-send delay, scheduled send, thread reply headers).
5. Build the Mail Web & Mobile UI:
   - Split-pane inbox (desktop) and swipeable single-pane inbox (phone), thread view, composer, folders, routing rules UI (including domain catch-all `*`), masked alias generator, and live DNS health checker (`MX`, `SPF`, `DKIM`, `DMARC`).
   - Render email HTML strictly inside a sandboxed `<iframe>` after server-side allowlist sanitization, with remote images blocked by default.
6. Write automated tests covering HMAC signature verification, 3-phase catch-all routing, threading, FTS5 search (`from:`, `has:attachment`, `is:unread`), and XSS sanitization payloads.
```
