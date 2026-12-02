import fs from "node:fs";
import path from "node:path";
import { getConfig } from "../lib/config";
import { getSqlite } from "./index";

export interface Migration {
  id: string;
  sql: string;
}

/**
 * Forward-only SQLite migrations.
 * Never modify an existing migration after release — always append a new one.
 */
export const MIGRATIONS: Migration[] = [
  {
    id: "0001_phase0_foundation",
    sql: `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('admin', 'user')),
  time_zone TEXT NOT NULL DEFAULT 'UTC',
  locale TEXT NOT NULL DEFAULT 'en',
  avatar_key TEXT,
  totp_secret_enc TEXT,
  totp_enabled INTEGER NOT NULL DEFAULT 0,
  recovery_codes_hash TEXT,
  disabled INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  ip TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  last_verified_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS passkeys (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  transports_json TEXT NOT NULL DEFAULT '[]',
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_passkeys_user_id ON passkeys(user_id);

CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scopes_json TEXT NOT NULL DEFAULT '[]',
  mailbox_ids_json TEXT,
  last_used_at INTEGER,
  expires_at INTEGER,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_api_keys_user_id ON api_keys(user_id);

CREATE TABLE IF NOT EXISTS branding_settings (
  id TEXT PRIMARY KEY NOT NULL,
  app_name TEXT NOT NULL DEFAULT 'WorkGrid',
  tagline TEXT NOT NULL DEFAULT 'Your self-hosted workspace',
  accent_color TEXT NOT NULL DEFAULT '#2563eb',
  logo_key TEXT,
  dark_logo_key TEXT,
  icon_key TEXT,
  footer_text TEXT NOT NULL DEFAULT '',
  support_url TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor_type TEXT NOT NULL CHECK(actor_type IN ('user', 'api_key', 'system', 'anonymous')),
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  ip TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user_id ON audit_logs(user_id);

CREATE TABLE IF NOT EXISTS background_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'running', 'done', 'failed')),
  run_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_background_jobs_status_run_at ON background_jobs(status, run_at);
`,
  },
  {
    id: "0002_phase1_mail",
    sql: `
CREATE TABLE IF NOT EXISTS domains (
  id TEXT PRIMARY KEY NOT NULL,
  hostname TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'active', 'disabled')),
  receiving_mode TEXT NOT NULL DEFAULT 'relay' CHECK(receiving_mode IN ('smtp', 'relay', 'resend', 'ses')),
  sending_mode TEXT NOT NULL DEFAULT 'smtp' CHECK(sending_mode IN ('smtp', 'resend', 'ses')),
  dkim_selector TEXT NOT NULL DEFAULT 'workgrid',
  dkim_private_key_enc TEXT,
  dkim_public_key TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mailboxes (
  id TEXT PRIMARY KEY NOT NULL,
  domain_id TEXT NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  local_part TEXT NOT NULL,
  display_name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'personal' CHECK(type IN ('personal', 'shared')),
  signature_html TEXT NOT NULL DEFAULT '',
  auto_reply_json TEXT,
  disabled INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE(domain_id, local_part)
);
CREATE INDEX IF NOT EXISTS idx_mailboxes_owner ON mailboxes(owner_user_id);

CREATE TABLE IF NOT EXISTS mailbox_members (
  mailbox_id TEXT NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'editor' CHECK(role IN ('owner', 'editor', 'viewer')),
  PRIMARY KEY (mailbox_id, user_id)
);

CREATE TABLE IF NOT EXISTS mailbox_aliases (
  id TEXT PRIMARY KEY NOT NULL,
  mailbox_id TEXT NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
  domain_id TEXT NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
  local_part TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  is_masked INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  UNIQUE(domain_id, local_part)
);

CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY NOT NULL,
  mailbox_id TEXT NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#64748b',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE(mailbox_id, name)
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY NOT NULL,
  mailbox_id TEXT NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK(direction IN ('inbound', 'outbound')),
  status TEXT NOT NULL CHECK(status IN ('received', 'sent', 'draft', 'scheduled', 'spam', 'trash', 'archived')),
  folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
  thread_id TEXT NOT NULL,
  provider_message_id TEXT,
  in_reply_to TEXT,
  references_json TEXT NOT NULL DEFAULT '[]',
  from_addr TEXT NOT NULL,
  to_addr TEXT NOT NULL,
  cc_addr TEXT NOT NULL DEFAULT '',
  bcc_addr TEXT NOT NULL DEFAULT '',
  reply_to TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  snippet TEXT NOT NULL DEFAULT '',
  text_body TEXT NOT NULL DEFAULT '',
  html_body TEXT NOT NULL DEFAULT '',
  raw_blob_key TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  is_starred INTEGER NOT NULL DEFAULT 0,
  snoozed_until INTEGER,
  spam_score INTEGER NOT NULL DEFAULT 0,
  spam_verdict TEXT NOT NULL DEFAULT 'inbox' CHECK(spam_verdict IN ('inbox', 'spam')),
  spam_signals_json TEXT NOT NULL DEFAULT '[]',
  scheduled_at INTEGER,
  trashed_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_mailbox_status_created ON messages(mailbox_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_mailbox_thread ON messages(mailbox_id, thread_id);
CREATE INDEX IF NOT EXISTS idx_messages_provider_id ON messages(provider_message_id);

CREATE TABLE IF NOT EXISTS message_attachments (
  id TEXT PRIMARY KEY NOT NULL,
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  content_id TEXT,
  disposition TEXT NOT NULL DEFAULT 'attachment' CHECK(disposition IN ('attachment', 'inline')),
  blob_key TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attachments_message_id ON message_attachments(message_id);

CREATE TABLE IF NOT EXISTS routing_rules (
  id TEXT PRIMARY KEY NOT NULL,
  scope TEXT NOT NULL CHECK(scope IN ('domain', 'mailbox')),
  domain_id TEXT REFERENCES domains(id) ON DELETE CASCADE,
  mailbox_id TEXT REFERENCES mailboxes(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  priority INTEGER NOT NULL DEFAULT 100,
  match_field TEXT NOT NULL CHECK(match_field IN ('to', 'from', 'subject', 'header', 'catch_all')),
  match_operator TEXT NOT NULL CHECK(match_operator IN ('equals', 'contains', 'ends_with', 'starts_with', 'wildcard')),
  match_value TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('store', 'folder', 'forward', 'spam', 'trash', 'reject')),
  target_mailbox_id TEXT REFERENCES mailboxes(id) ON DELETE SET NULL,
  target_folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
  forward_to TEXT,
  keep_copy INTEGER NOT NULL DEFAULT 1,
  reject_reason TEXT,
  match_count INTEGER NOT NULL DEFAULT 0,
  last_matched_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_routing_rules_domain ON routing_rules(domain_id, priority);
CREATE INDEX IF NOT EXISTS idx_routing_rules_mailbox ON routing_rules(mailbox_id, priority);

CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  is_blocked INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(user_id, email)
);

-- FTS5 virtual table for fast full-text search across Mail
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
  subject,
  from_addr,
  to_addr,
  text_body,
  content='messages',
  content_rowid='rowid'
);

CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
  INSERT INTO messages_fts(rowid, subject, from_addr, to_addr, text_body)
  VALUES (new.rowid, new.subject, new.from_addr, new.to_addr, new.text_body);
END;

CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, subject, from_addr, to_addr, text_body)
  VALUES ('delete', old.rowid, old.subject, old.from_addr, old.to_addr, old.text_body);
END;

CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE OF subject, from_addr, to_addr, text_body ON messages BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, subject, from_addr, to_addr, text_body)
  VALUES ('delete', old.rowid, old.subject, old.from_addr, old.to_addr, old.text_body);
  INSERT INTO messages_fts(rowid, subject, from_addr, to_addr, text_body)
  VALUES (new.rowid, new.subject, new.from_addr, new.to_addr, new.text_body);
END;
`,
  },
  {
    id: "0003_phase2_calendar_booking_notify",
    sql: `
CREATE TABLE IF NOT EXISTS system_kv (
  key TEXT PRIMARY KEY NOT NULL,
  value_enc TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS calendar_events (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ical_uid TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#2563eb',
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  all_day INTEGER NOT NULL DEFAULT 0,
  time_zone TEXT NOT NULL DEFAULT 'UTC',
  rrule TEXT,
  exdates_json TEXT NOT NULL DEFAULT '[]',
  attendees_json TEXT NOT NULL DEFAULT '[]',
  reminder_offsets_json TEXT NOT NULL DEFAULT '[120,30,5]',
  sequence INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'local' CHECK(source IN ('local', 'import', 'booking', 'invite')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(user_id, ical_uid)
);
CREATE INDEX IF NOT EXISTS idx_calendar_events_user_range ON calendar_events(user_id, starts_at, ends_at);

CREATE TABLE IF NOT EXISTS calendar_event_overrides (
  id TEXT PRIMARY KEY NOT NULL,
  event_id TEXT NOT NULL REFERENCES calendar_events(id) ON DELETE CASCADE,
  recurrence_ms INTEGER NOT NULL,
  starts_at INTEGER,
  ends_at INTEGER,
  title TEXT,
  location TEXT,
  cancelled INTEGER NOT NULL DEFAULT 0,
  UNIQUE(event_id, recurrence_ms)
);

CREATE TABLE IF NOT EXISTS booking_types (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  duration_minutes INTEGER NOT NULL DEFAULT 30,
  buffer_before_min INTEGER NOT NULL DEFAULT 0,
  buffer_after_min INTEGER NOT NULL DEFAULT 0,
  location TEXT NOT NULL DEFAULT '',
  availability_json TEXT NOT NULL,
  min_notice_hours INTEGER NOT NULL DEFAULT 2,
  max_days_ahead INTEGER NOT NULL DEFAULT 60,
  daily_limit INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  mailbox_id TEXT REFERENCES mailboxes(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_booking_types_user ON booking_types(user_id);

CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY NOT NULL,
  booking_type_id TEXT NOT NULL REFERENCES booking_types(id) ON DELETE CASCADE,
  calendar_event_id TEXT REFERENCES calendar_events(id) ON DELETE SET NULL,
  guest_name TEXT NOT NULL,
  guest_email TEXT NOT NULL,
  guest_notes TEXT NOT NULL DEFAULT '',
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('confirmed', 'cancelled')),
  cancel_token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bookings_type_starts ON bookings(booking_type_id, starts_at);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id);

CREATE TABLE IF NOT EXISTS notification_prefs (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  daily_digest_enabled INTEGER NOT NULL DEFAULT 1,
  daily_digest_time TEXT NOT NULL DEFAULT '08:00',
  event_reminders_json TEXT NOT NULL DEFAULT '[120,30,5]',
  new_mail_push INTEGER NOT NULL DEFAULT 1,
  skip_all_day_reminders INTEGER NOT NULL DEFAULT 1,
  calendar_feed_token TEXT UNIQUE
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link_url TEXT NOT NULL DEFAULT '',
  dedupe_key TEXT UNIQUE,
  read_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at DESC);
`,
  },
];

export interface MigrateResult {
  applied: string[];
  backupPath: string | null;
}

/**
 * Runs forward-only migrations. If there are pending migrations and an existing
 * database already has applied migrations (i.e. not a brand-new empty DB),
 * creates an online SQLite backup in DATA_DIR/backups/ first.
 */
export async function runMigrations(): Promise<MigrateResult> {
  const sqlite = getSqlite();
  const { backupsDir } = getConfig();

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS _workgrid_migrations (
      id TEXT PRIMARY KEY NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  const appliedRows = sqlite
    .prepare("SELECT id FROM _workgrid_migrations ORDER BY applied_at ASC")
    .all() as Array<{ id: string }>;
  const appliedSet = new Set(appliedRows.map((r) => r.id));

  const pending = MIGRATIONS.filter((m) => !appliedSet.has(m.id));
  if (pending.length === 0) {
    return { applied: [], backupPath: null };
  }

  let backupPath: string | null = null;
  if (appliedRows.length > 0) {
    fs.mkdirSync(backupsDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    backupPath = path.join(backupsDir, `pre-migration-${stamp}.db`);
    await sqlite.backup(backupPath);
  }

  const insertMigration = sqlite.prepare(
    "INSERT INTO _workgrid_migrations (id, applied_at) VALUES (?, ?)",
  );

  const applied: string[] = [];
  for (const migration of pending) {
    const tx = sqlite.transaction(() => {
      sqlite.exec(migration.sql);
      insertMigration.run(migration.id, Date.now());
    });
    tx();
    applied.push(migration.id);
  }

  return { applied, backupPath };
}
