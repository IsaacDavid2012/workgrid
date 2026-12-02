# 03 — Data Model & Storage Layout

## 1. Database Engine & Conventions
- **Default:** SQLite 3 (`better-sqlite3`, `PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;`).
- **Optional scale-out:** PostgreSQL 16+ via `DATABASE_URL` (managed through Drizzle ORM schema + dual SQL migrations).
- **IDs:** Prefixed ULID/nanoid strings (`usr_`, `dom_`, `mbx_`, `msg_`, `evt_`, `nte_`, `fed_`, `art_`, `fil_`, `job_`).
- **Timestamps:** UTC integer epoch milliseconds (`created_at`, `updated_at`), formatted in user's IANA timezone at read/render time.

## 2. Core Tables

### 2.1 Auth, Users & Branding
- `users (id, email UNIQUE, display_name, password_hash, role ['admin'|'user'], time_zone, locale, avatar_key, totp_secret_enc, totp_enabled, recovery_codes_hash, disabled, created_at, updated_at)`
- `sessions (id, user_id FK, token_hash UNIQUE, ip, user_agent, expires_at, created_at)`
- `passkeys (id, user_id FK, credential_id UNIQUE, public_key, counter, transports_json, name, created_at, last_used_at)`
- `api_keys (id, user_id FK, name, key_prefix, key_hash UNIQUE, scopes_json, mailbox_ids_json, last_used_at, expires_at, revoked_at, created_at)`
- `branding_settings (id='default', app_name, tagline, accent_color, logo_key, dark_logo_key, icon_key, updated_at)`
- `audit_logs (id, user_id, actor_type, action, target_type, target_id, ip, metadata_json, created_at)`

### 2.2 Mail
- `domains (id, hostname UNIQUE, status ['pending'|'active'|'disabled'], receiving_mode ['smtp'|'relay'|'resend'|'ses'], sending_mode ['smtp'|'resend'|'ses'], dkim_selector, dkim_private_key_enc, created_at)`
- `mailboxes (id, domain_id FK, owner_user_id FK, local_part, display_name, type ['personal'|'shared'], signature_html, auto_reply_json, disabled, created_at)` — UNIQUE `(domain_id, local_part)`
- `mailbox_members (mailbox_id FK, user_id FK, role ['owner'|'editor'|'viewer'])`
- `mailbox_aliases (id, mailbox_id FK, domain_id FK, local_part, label, is_masked, enabled, created_at)`
- `folders (id, mailbox_id FK, name, color, sort_order, created_at)`
- `messages (id, mailbox_id FK, direction ['inbound'|'outbound'], status ['received'|'sent'|'draft'|'scheduled'|'spam'|'trash'], folder_id FK, thread_id, provider_message_id, in_reply_to, references_json, from_addr, to_addr, cc_addr, bcc_addr, reply_to, subject, snippet, text_body, html_body, raw_blob_key, is_read, is_starred, snoozed_until, spam_score, spam_verdict, spam_signals_json, scheduled_at, trashed_at, created_at)`
- `message_attachments (id, message_id FK, filename, content_type, size_bytes, content_id, disposition ['attachment'|'inline'], blob_key)`
- `routing_rules (id, scope ['domain'|'mailbox'], domain_id FK, mailbox_id FK, name, enabled, priority, match_field, match_operator, match_value, action ['store'|'folder'|'forward'|'spam'|'trash'|'reject'], target_mailbox_id, target_folder_id, forward_to, keep_copy, reject_reason, match_count, last_matched_at)`
- `messages_fts` (SQLite FTS5 virtual table indexing `subject`, `from_addr`, `to_addr`, `text_body`, synced via triggers).

### 2.3 Calendar & Booking
- `calendar_events (id, user_id FK, ical_uid, title, description, location, color, starts_at, ends_at, all_day, time_zone, rrule, exdates_json, attendees_json, reminder_offsets_json DEFAULT '[120,30,5]', source ['local'|'import'|'booking'|'invite'], created_at, updated_at)`
- `calendar_event_overrides (id, event_id FK, recurrence_ms, starts_at, ends_at, title, location, cancelled)`
- `booking_types (id, user_id FK, slug UNIQUE, title, description, duration_minutes, buffer_before_min, buffer_after_min, location, availability_json, min_notice_hours, max_days_ahead, active, mailbox_id FK)`
- `bookings (id, booking_type_id FK, calendar_event_id FK, guest_name, guest_email, guest_notes, starts_at, ends_at, status ['confirmed'|'cancelled'], cancel_token_hash, created_at)`

### 2.4 Notes
- `note_folders (id, user_id FK, parent_id FK, name, icon, sort_order, created_at)`
- `notes (id, user_id FK, folder_id FK, title, content_md, is_pinned, is_archived, is_trashed, source_url, source_rss_item_id, share_token UNIQUE, share_expires_at, created_at, updated_at)`
- `note_tags (id, user_id FK, name, color)` + `note_tag_links (note_id FK, tag_id FK)`
- `note_revisions (id, note_id FK, title, content_md, created_at)`
- `note_attachments (id, note_id FK, filename, content_type, size_bytes, blob_key, created_at)`
- `notes_fts` (FTS5 virtual table on `title`, `content_md`, synced via triggers).

### 2.5 RSS Feeds
- `rss_folders (id, user_id FK, name, sort_order, created_at)`
- `rss_feeds (id, user_id FK, folder_id FK, title, feed_url, site_url, icon_url, etag, last_modified, fetch_interval_min DEFAULT 30, last_fetched_at, last_error, error_count, active, created_at)`
- `rss_items (id, feed_id FK, user_id FK, guid, url, title, author, summary_html, content_html, full_text_html, image_url, published_at, is_read, is_starred, saved_note_id FK, created_at)` — UNIQUE `(feed_id, guid)`
- `rss_items_fts` (FTS5 virtual table on `title`, `summary_html`, `full_text_html`).

### 2.6 Files, Contacts, Notifications & Jobs
- `drive_items (id, user_id FK, parent_id FK, kind ['file'|'folder'], name, content_type, size_bytes, blob_key, share_token UNIQUE, share_password_hash, share_expires_at, trashed_at, created_at, updated_at)`
- `contacts (id, user_id FK, email, name, company, phone, notes, is_blocked, created_at, updated_at)` — UNIQUE `(user_id, email)`
- `push_subscriptions (id, user_id FK, endpoint UNIQUE, p256dh, auth, user_agent, created_at)`
- `notification_prefs (user_id PK FK, daily_digest_enabled DEFAULT 1, daily_digest_time DEFAULT '08:00', event_reminders_json DEFAULT '[120,30,5]', new_mail_push DEFAULT 1, skip_all_day_reminders DEFAULT 1)`
- `notifications (id, user_id FK, type, title, body, link_url, dedupe_key UNIQUE, read_at, created_at)`
- `background_jobs (id, type, payload_json, status ['pending'|'running'|'done'|'failed'], run_at, attempts, max_attempts, last_error, created_at, updated_at)`

## 3. On-Disk Storage Layout (`/data`)
```text
/data/
├── workgrid.db              # SQLite database (WAL + SHM alongside)
├── branding.json           # Optional declarative branding overrides
├── blobs/
│   ├── raw-mail/<yyyy>/<mm>/<msg_id>.eml
│   ├── attachments/<att_id>
│   ├── drive/<user_id>/<item_id>
│   ├── notes/<note_id>/<att_id>
│   └── branding/<logo|icon>
├── backups/
│   └── workgrid-backup-<timestamp>.tar.gz
└── mounted/                # Optional bind-mount of host project folder (e.g. /jarvis/WORK:ro)
```

## 4. Key Indexes
- `messages(mailbox_id, status, created_at DESC)` and `messages(mailbox_id, thread_id)`
- `calendar_events(user_id, starts_at, ends_at)` and `calendar_events(user_id, ical_uid)`
- `notes(user_id, folder_id, is_pinned DESC, updated_at DESC)`
- `rss_items(user_id, is_read, published_at DESC)` and `rss_items(feed_id, published_at DESC)`
- `background_jobs(status, run_at)`
