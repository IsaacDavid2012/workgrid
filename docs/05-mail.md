# 05 — Mail Subsystem Specification

## 1. Receiving Mail (Two Modes, Both Supported)
1. **Built-in SMTP Listener (`smtp-server`, default port 25, disable with `SMTP_INBOUND_PORT=0`)**:
   - Supports STARTTLS (`SMTP_TLS_KEY` + `SMTP_TLS_CERT`), size cap (default 36 MiB raw), and immediate `550` rejection for domain block rules.
2. **HMAC-Signed Webhook Relay (`POST /api/inbound`)**:
   - Ideal for servers behind Cloudflare Tunnel or NAT where port 25 is closed.
   - Ships with an MIT-licensed companion Cloudflare Email Routing Worker (`deploy/cf-email-relay/`) that verifies size (≤25 MiB), signs `v1\n<timestamp>\n<from>\n<to>\n` + raw MIME bytes with `HMAC-SHA256(INBOUND_WEBHOOK_SECRET)`, rejects replays older than 5 minutes, and applies `store` / `forward` / `reject` decisions at the edge.

## 2. Inbound Processing Pipeline
1. Store raw `.eml` bytes to `/data/blobs/raw-mail/...` immediately, enqueue `mail.parse_inbound` in `background_jobs`, return routing decision to SMTP/relay.
2. Worker parses MIME via `postal-mime`, enforcing strict attachment count (≤20) and decoded size caps.
3. Resolve recipient in 3 deterministic phases:
   - **Phase 1:** Domain `reject` (block) rules.
   - **Phase 2:** Exact mailbox, alias, or masked address (disabled masked addresses reject instead of falling through to catch-all).
   - **Phase 3:** Domain catch-all (`*`) / forwarding rules.
4. Threading: match `In-Reply-To` and `References` headers against existing `provider_message_id` / `thread_id`; fallback to normalized `Subject` within 30 days.
5. Spam & Auth checks (`mailauth` + rule engine):
   - Verify SPF, DKIM, DMARC results (or trust Cloudflare Email Routing `Authentication-Results` when coming from verified relay).
   - Score suspicious headers/links/new-sender signals; assign `verdict: inbox | spam`.
6. Auto-harvest sender into `contacts`, insert into `messages` + `messages_fts`, emit WebSocket event, and enqueue Web Push notification if `verdict === "inbox"`.

## 3. Outbound Delivery
- **Primary adapters (selectable globally or per domain):**
  - **SMTP Relay (`SMTP_URL`)**: works with Resend (`smtps://resend:<key>@smtp.resend.com:465`), Amazon SES, Postmark, Mailgun, or self-hosted Postfix.
  - **Native Resend HTTP API** (`RESEND_API_KEY`) and **Amazon SESv2 API**.
- **Undo-Send & Scheduled Send:**
  - Outbound messages enter `background_jobs` with `run_at = now + undo_delay_sec` (or `scheduled_at`). Canceling before `run_at` flips the message back to `draft` cleanly.
- **Attachments:**
  - Direct upload, attach from **Files (Drive)**, or attach directly from an enabled **Mounted Host Folder** (no double-upload).
  - Files exceeding provider attachment caps (e.g. >20 MB) can optionally convert to expiring 30-day download links.

## 4. Safe Email HTML Rendering (Critical Security Requirement)
Untrusted email HTML is a primary XSS vector:
- Sanitize server-side with strict allowlist (`DOMPurify` / `sanitize-html`: strip `<script>`, `<iframe>`, `<object>`, `<form>`, event handlers, `javascript:` URLs, unsafe CSS).
- Render inside a **sandboxed `<iframe>`** (`sandbox="allow-popups allow-popups-to-escape-sandbox"`) with strict CSP.
- **Remote images blocked by default** ("Load remote images" button per message or "Always allow for this sender") to prevent tracking pixels.

## 5. DNS Health Checker
Built-in DNS lookup page per domain checking live `MX`, `SPF`, `DKIM`, `DMARC`, and `MTA-STS` records with clear green/amber/red status and copy-paste records for Cloudflare or any DNS host.
