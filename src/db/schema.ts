import { sqliteTable, text, integer, index, uniqueIndex, primaryKey } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  displayName: text("display_name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["admin", "user"] })
    .notNull()
    .default("user"),
  timeZone: text("time_zone").notNull().default("UTC"),
  locale: text("locale").notNull().default("en"),
  avatarKey: text("avatar_key"),
  totpSecretEnc: text("totp_secret_enc"),
  totpEnabled: integer("totp_enabled", { mode: "boolean" }).notNull().default(false),
  recoveryCodesHash: text("recovery_codes_hash"), // JSON array of SHA-256 hashes
  disabled: integer("disabled", { mode: "boolean" }).notNull().default(false),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    ip: text("ip").notNull(),
    userAgent: text("user_agent").notNull().default(""),
    lastVerifiedAt: integer("last_verified_at").notNull(), // For 5-min step-up auth
    expiresAt: integer("expires_at").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("idx_sessions_user_id").on(t.userId), index("idx_sessions_expires_at").on(t.expiresAt)],
);

export const passkeys = sqliteTable(
  "passkeys",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    credentialId: text("credential_id").notNull().unique(),
    publicKey: text("public_key").notNull(), // base64url encoded Uint8Array
    counter: integer("counter").notNull().default(0),
    transportsJson: text("transports_json").notNull().default("[]"),
    name: text("name").notNull(),
    createdAt: integer("created_at").notNull(),
    lastUsedAt: integer("last_used_at"),
  },
  (t) => [index("idx_passkeys_user_id").on(t.userId)],
);

export const apiKeys = sqliteTable(
  "api_keys",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    keyPrefix: text("key_prefix").notNull(),
    keyHash: text("key_hash").notNull().unique(),
    scopesJson: text("scopes_json").notNull().default("[]"),
    mailboxIdsJson: text("mailbox_ids_json"),
    lastUsedAt: integer("last_used_at"),
    expiresAt: integer("expires_at"),
    revokedAt: integer("revoked_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("idx_api_keys_user_id").on(t.userId)],
);

export const brandingSettings = sqliteTable("branding_settings", {
  id: text("id").primaryKey(), // always 'default'
  appName: text("app_name").notNull().default("WorkGrid"),
  tagline: text("tagline").notNull().default("Your self-hosted workspace"),
  accentColor: text("accent_color").notNull().default("#2563eb"),
  logoKey: text("logo_key"),
  darkLogoKey: text("dark_logo_key"),
  iconKey: text("icon_key"),
  footerText: text("footer_text").notNull().default(""),
  supportUrl: text("support_url").notNull().default(""),
  updatedAt: integer("updated_at").notNull(),
});

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    actorType: text("actor_type", { enum: ["user", "api_key", "system", "anonymous"] }).notNull(),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    ip: text("ip").notNull(),
    metadataJson: text("metadata_json").notNull().default("{}"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("idx_audit_logs_created_at").on(t.createdAt),
    index("idx_audit_logs_user_id").on(t.userId),
  ],
);

export const backgroundJobs = sqliteTable(
  "background_jobs",
  {
    id: text("id").primaryKey(),
    type: text("type").notNull(),
    payloadJson: text("payload_json").notNull().default("{}"),
    status: text("status", { enum: ["pending", "running", "done", "failed"] })
      .notNull()
      .default("pending"),
    runAt: integer("run_at").notNull(),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    lastError: text("last_error"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [index("idx_background_jobs_status_run_at").on(t.status, t.runAt)],
);

export type UserRow = typeof users.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;
export type PasskeyRow = typeof passkeys.$inferSelect;
export type ApiKeyRow = typeof apiKeys.$inferSelect;
export type BrandingRow = typeof brandingSettings.$inferSelect;
export type AuditLogRow = typeof auditLogs.$inferSelect;
export type BackgroundJobRow = typeof backgroundJobs.$inferSelect;

// ========================
// Phase 1: Mail & Contacts
// ========================

export const domains = sqliteTable("domains", {
  id: text("id").primaryKey(),
  hostname: text("hostname").notNull().unique(),
  status: text("status", { enum: ["pending", "active", "disabled"] })
    .notNull()
    .default("pending"),
  receivingMode: text("receiving_mode", { enum: ["smtp", "relay", "resend", "ses"] })
    .notNull()
    .default("relay"),
  sendingMode: text("sending_mode", { enum: ["smtp", "resend", "ses"] })
    .notNull()
    .default("smtp"),
  dkimSelector: text("dkim_selector").notNull().default("workgrid"),
  dkimPrivateKeyEnc: text("dkim_private_key_enc"),
  dkimPublicKey: text("dkim_public_key"),
  createdAt: integer("created_at").notNull(),
});

export const mailboxes = sqliteTable(
  "mailboxes",
  {
    id: text("id").primaryKey(),
    domainId: text("domain_id")
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    localPart: text("local_part").notNull(),
    displayName: text("display_name").notNull(),
    type: text("type", { enum: ["personal", "shared"] })
      .notNull()
      .default("personal"),
    signatureHtml: text("signature_html").notNull().default(""),
    autoReplyJson: text("auto_reply_json"),
    disabled: integer("disabled", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("uq_mailboxes_domain_local").on(t.domainId, t.localPart),
    index("idx_mailboxes_owner").on(t.ownerUserId),
  ],
);

export const mailboxMembers = sqliteTable(
  "mailbox_members",
  {
    mailboxId: text("mailbox_id")
      .notNull()
      .references(() => mailboxes.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["owner", "editor", "viewer"] })
      .notNull()
      .default("editor"),
  },
  (t) => [primaryKey({ columns: [t.mailboxId, t.userId] })],
);

export const mailboxAliases = sqliteTable(
  "mailbox_aliases",
  {
    id: text("id").primaryKey(),
    mailboxId: text("mailbox_id")
      .notNull()
      .references(() => mailboxes.id, { onDelete: "cascade" }),
    domainId: text("domain_id")
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
    localPart: text("local_part").notNull(),
    label: text("label").notNull().default(""),
    isMasked: integer("is_masked", { mode: "boolean" }).notNull().default(false),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("uq_aliases_domain_local").on(t.domainId, t.localPart)],
);

export const folders = sqliteTable(
  "folders",
  {
    id: text("id").primaryKey(),
    mailboxId: text("mailbox_id")
      .notNull()
      .references(() => mailboxes.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull().default("#64748b"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("uq_folders_mailbox_name").on(t.mailboxId, t.name)],
);

export const messages = sqliteTable(
  "messages",
  {
    id: text("id").primaryKey(),
    mailboxId: text("mailbox_id")
      .notNull()
      .references(() => mailboxes.id, { onDelete: "cascade" }),
    direction: text("direction", { enum: ["inbound", "outbound"] }).notNull(),
    status: text("status", {
      enum: ["received", "sent", "draft", "scheduled", "spam", "trash", "archived"],
    }).notNull(),
    folderId: text("folder_id").references(() => folders.id, { onDelete: "set null" }),
    threadId: text("thread_id").notNull(),
    providerMessageId: text("provider_message_id"),
    inReplyTo: text("in_reply_to"),
    referencesJson: text("references_json").notNull().default("[]"),
    fromAddr: text("from_addr").notNull(),
    toAddr: text("to_addr").notNull(),
    ccAddr: text("cc_addr").notNull().default(""),
    bccAddr: text("bcc_addr").notNull().default(""),
    replyTo: text("reply_to").notNull().default(""),
    subject: text("subject").notNull().default(""),
    snippet: text("snippet").notNull().default(""),
    textBody: text("text_body").notNull().default(""),
    htmlBody: text("html_body").notNull().default(""),
    rawBlobKey: text("raw_blob_key"),
    isRead: integer("is_read", { mode: "boolean" }).notNull().default(false),
    isStarred: integer("is_starred", { mode: "boolean" }).notNull().default(false),
    snoozedUntil: integer("snoozed_until"),
    spamScore: integer("spam_score").notNull().default(0),
    spamVerdict: text("spam_verdict", { enum: ["inbox", "spam"] })
      .notNull()
      .default("inbox"),
    spamSignalsJson: text("spam_signals_json").notNull().default("[]"),
    scheduledAt: integer("scheduled_at"),
    trashedAt: integer("trashed_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("idx_messages_mailbox_status_created").on(t.mailboxId, t.status, t.createdAt),
    index("idx_messages_mailbox_thread").on(t.mailboxId, t.threadId),
    index("idx_messages_provider_id").on(t.providerMessageId),
  ],
);

export const messageAttachments = sqliteTable(
  "message_attachments",
  {
    id: text("id").primaryKey(),
    messageId: text("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    contentId: text("content_id"),
    disposition: text("disposition", { enum: ["attachment", "inline"] })
      .notNull()
      .default("attachment"),
    blobKey: text("blob_key").notNull(),
  },
  (t) => [index("idx_attachments_message_id").on(t.messageId)],
);

export const routingRules = sqliteTable(
  "routing_rules",
  {
    id: text("id").primaryKey(),
    scope: text("scope", { enum: ["domain", "mailbox"] }).notNull(),
    domainId: text("domain_id").references(() => domains.id, { onDelete: "cascade" }),
    mailboxId: text("mailbox_id").references(() => mailboxes.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    priority: integer("priority").notNull().default(100),
    matchField: text("match_field", {
      enum: ["to", "from", "subject", "header", "catch_all"],
    }).notNull(),
    matchOperator: text("match_operator", {
      enum: ["equals", "contains", "ends_with", "starts_with", "wildcard"],
    }).notNull(),
    matchValue: text("match_value").notNull(),
    action: text("action", {
      enum: ["store", "folder", "forward", "spam", "trash", "reject"],
    }).notNull(),
    targetMailboxId: text("target_mailbox_id").references(() => mailboxes.id, {
      onDelete: "set null",
    }),
    targetFolderId: text("target_folder_id").references(() => folders.id, {
      onDelete: "set null",
    }),
    forwardTo: text("forward_to"),
    keepCopy: integer("keep_copy", { mode: "boolean" }).notNull().default(true),
    rejectReason: text("reject_reason"),
    matchCount: integer("match_count").notNull().default(0),
    lastMatchedAt: integer("last_matched_at"),
  },
  (t) => [
    index("idx_routing_rules_domain").on(t.domainId, t.priority),
    index("idx_routing_rules_mailbox").on(t.mailboxId, t.priority),
  ],
);

export const contacts = sqliteTable(
  "contacts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    name: text("name").notNull().default(""),
    company: text("company").notNull().default(""),
    phone: text("phone").notNull().default(""),
    notes: text("notes").notNull().default(""),
    isBlocked: integer("is_blocked", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [uniqueIndex("uq_contacts_user_email").on(t.userId, t.email)],
);

export type DomainRow = typeof domains.$inferSelect;
export type MailboxRow = typeof mailboxes.$inferSelect;
export type MailboxAliasRow = typeof mailboxAliases.$inferSelect;
export type FolderRow = typeof folders.$inferSelect;
export type MessageRow = typeof messages.$inferSelect;
export type MessageAttachmentRow = typeof messageAttachments.$inferSelect;
export type RoutingRuleRow = typeof routingRules.$inferSelect;
export type ContactRow = typeof contacts.$inferSelect;

// ==============================================
// Phase 2: Calendar, Booking & Notifications
// ==============================================

export const systemKv = sqliteTable("system_kv", {
  key: text("key").primaryKey(),
  valueEnc: text("value_enc").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const calendarEvents = sqliteTable(
  "calendar_events",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    icalUid: text("ical_uid").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    location: text("location").notNull().default(""),
    color: text("color").notNull().default("#2563eb"),
    startsAt: integer("starts_at").notNull(),
    endsAt: integer("ends_at").notNull(),
    allDay: integer("all_day", { mode: "boolean" }).notNull().default(false),
    timeZone: text("time_zone").notNull().default("UTC"),
    rrule: text("rrule"),
    exdatesJson: text("exdates_json").notNull().default("[]"),
    attendeesJson: text("attendees_json").notNull().default("[]"),
    reminderOffsetsJson: text("reminder_offsets_json").notNull().default("[120,30,5]"),
    sequence: integer("sequence").notNull().default(0),
    source: text("source", { enum: ["local", "import", "booking", "invite"] })
      .notNull()
      .default("local"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    index("idx_calendar_events_user_range").on(t.userId, t.startsAt, t.endsAt),
    uniqueIndex("uq_calendar_events_user_uid").on(t.userId, t.icalUid),
  ],
);

export const calendarEventOverrides = sqliteTable(
  "calendar_event_overrides",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => calendarEvents.id, { onDelete: "cascade" }),
    recurrenceMs: integer("recurrence_ms").notNull(),
    startsAt: integer("starts_at"),
    endsAt: integer("ends_at"),
    title: text("title"),
    location: text("location"),
    cancelled: integer("cancelled", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [uniqueIndex("uq_overrides_event_recurrence").on(t.eventId, t.recurrenceMs)],
);

export const bookingTypes = sqliteTable(
  "booking_types",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    durationMinutes: integer("duration_minutes").notNull().default(30),
    bufferBeforeMin: integer("buffer_before_min").notNull().default(0),
    bufferAfterMin: integer("buffer_after_min").notNull().default(0),
    location: text("location").notNull().default(""),
    availabilityJson: text("availability_json").notNull(),
    minNoticeHours: integer("min_notice_hours").notNull().default(2),
    maxDaysAhead: integer("max_days_ahead").notNull().default(60),
    dailyLimit: integer("daily_limit").notNull().default(0), // 0 = unlimited
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    mailboxId: text("mailbox_id").references(() => mailboxes.id, { onDelete: "set null" }),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("idx_booking_types_user").on(t.userId)],
);

export const bookings = sqliteTable(
  "bookings",
  {
    id: text("id").primaryKey(),
    bookingTypeId: text("booking_type_id")
      .notNull()
      .references(() => bookingTypes.id, { onDelete: "cascade" }),
    calendarEventId: text("calendar_event_id").references(() => calendarEvents.id, {
      onDelete: "set null",
    }),
    guestName: text("guest_name").notNull(),
    guestEmail: text("guest_email").notNull(),
    guestNotes: text("guest_notes").notNull().default(""),
    startsAt: integer("starts_at").notNull(),
    endsAt: integer("ends_at").notNull(),
    status: text("status", { enum: ["confirmed", "cancelled"] })
      .notNull()
      .default("confirmed"),
    cancelTokenHash: text("cancel_token_hash").notNull().unique(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("idx_bookings_type_starts").on(t.bookingTypeId, t.startsAt)],
);

export const pushSubscriptions = sqliteTable(
  "push_subscriptions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent").notNull().default(""),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("idx_push_subs_user").on(t.userId)],
);

export const notificationPrefs = sqliteTable("notification_prefs", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  dailyDigestEnabled: integer("daily_digest_enabled", { mode: "boolean" }).notNull().default(true),
  dailyDigestTime: text("daily_digest_time").notNull().default("08:00"),
  eventRemindersJson: text("event_reminders_json").notNull().default("[120,30,5]"),
  newMailPush: integer("new_mail_push", { mode: "boolean" }).notNull().default(true),
  skipAllDayReminders: integer("skip_all_day_reminders", { mode: "boolean" })
    .notNull()
    .default(true),
  calendarFeedToken: text("calendar_feed_token").unique(),
});

export const notifications = sqliteTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    linkUrl: text("link_url").notNull().default(""),
    dedupeKey: text("dedupe_key").unique(),
    readAt: integer("read_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("idx_notifications_user_created").on(t.userId, t.createdAt)],
);

export type CalendarEventRow = typeof calendarEvents.$inferSelect;
export type CalendarEventOverrideRow = typeof calendarEventOverrides.$inferSelect;
export type BookingTypeRow = typeof bookingTypes.$inferSelect;
export type BookingRow = typeof bookings.$inferSelect;
export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;
export type NotificationPrefRow = typeof notificationPrefs.$inferSelect;
export type NotificationRow = typeof notifications.$inferSelect;

// ==============================================
// Phase 3: Notes & RSS Feeds
// ==============================================

export const noteFolders = sqliteTable(
  "note_folders",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    parentId: text("parent_id"),
    name: text("name").notNull(),
    icon: text("icon").notNull().default("folder"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("idx_note_folders_user").on(t.userId)],
);

export const notes = sqliteTable(
  "notes",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    folderId: text("folder_id").references(() => noteFolders.id, { onDelete: "set null" }),
    title: text("title").notNull().default("Untitled"),
    contentMd: text("content_md").notNull().default(""),
    isPinned: integer("is_pinned", { mode: "boolean" }).notNull().default(false),
    isArchived: integer("is_archived", { mode: "boolean" }).notNull().default(false),
    isTrashed: integer("is_trashed", { mode: "boolean" }).notNull().default(false),
    sourceUrl: text("source_url"),
    sourceRssItemId: text("source_rss_item_id"),
    shareToken: text("share_token").unique(),
    shareExpiresAt: integer("share_expires_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    index("idx_notes_user_folder_pinned_updated").on(
      t.userId,
      t.folderId,
      t.isPinned,
      t.updatedAt,
    ),
  ],
);

export const noteTags = sqliteTable(
  "note_tags",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull().default("#2563eb"),
  },
  (t) => [uniqueIndex("uq_note_tags_user_name").on(t.userId, t.name)],
);

export const noteTagLinks = sqliteTable(
  "note_tag_links",
  {
    noteId: text("note_id")
      .notNull()
      .references(() => notes.id, { onDelete: "cascade" }),
    tagId: text("tag_id")
      .notNull()
      .references(() => noteTags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.noteId, t.tagId] })],
);

export const noteRevisions = sqliteTable(
  "note_revisions",
  {
    id: text("id").primaryKey(),
    noteId: text("note_id")
      .notNull()
      .references(() => notes.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    contentMd: text("content_md").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("idx_note_revisions_note_created").on(t.noteId, t.createdAt)],
);

export const noteAttachments = sqliteTable(
  "note_attachments",
  {
    id: text("id").primaryKey(),
    noteId: text("note_id")
      .notNull()
      .references(() => notes.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    blobKey: text("blob_key").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("idx_note_attachments_note").on(t.noteId)],
);

export const rssFolders = sqliteTable(
  "rss_folders",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("uq_rss_folders_user_name").on(t.userId, t.name)],
);

export const rssFeeds = sqliteTable(
  "rss_feeds",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    folderId: text("folder_id").references(() => rssFolders.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    feedUrl: text("feed_url").notNull(),
    siteUrl: text("site_url").notNull().default(""),
    iconUrl: text("icon_url"),
    etag: text("etag"),
    lastModified: text("last_modified"),
    fetchIntervalMin: integer("fetch_interval_min").notNull().default(30),
    lastFetchedAt: integer("last_fetched_at"),
    lastError: text("last_error"),
    errorCount: integer("error_count").notNull().default(0),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("uq_rss_feeds_user_url").on(t.userId, t.feedUrl)],
);

export const rssItems = sqliteTable(
  "rss_items",
  {
    id: text("id").primaryKey(),
    feedId: text("feed_id")
      .notNull()
      .references(() => rssFeeds.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    guid: text("guid").notNull(),
    url: text("url").notNull().default(""),
    title: text("title").notNull(),
    author: text("author").notNull().default(""),
    summaryHtml: text("summary_html").notNull().default(""),
    contentHtml: text("content_html").notNull().default(""),
    fullTextHtml: text("full_text_html"),
    imageUrl: text("image_url"),
    publishedAt: integer("published_at").notNull(),
    isRead: integer("is_read", { mode: "boolean" }).notNull().default(false),
    isStarred: integer("is_starred", { mode: "boolean" }).notNull().default(false),
    savedNoteId: text("saved_note_id").references(() => notes.id, { onDelete: "set null" }),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("uq_rss_items_feed_guid").on(t.feedId, t.guid),
    index("idx_rss_items_user_read_pub").on(t.userId, t.isRead, t.publishedAt),
    index("idx_rss_items_feed_pub").on(t.feedId, t.publishedAt),
  ],
);

export type NoteFolderRow = typeof noteFolders.$inferSelect;
export type NoteRow = typeof notes.$inferSelect;
export type NoteTagRow = typeof noteTags.$inferSelect;
export type NoteRevisionRow = typeof noteRevisions.$inferSelect;
export type NoteAttachmentRow = typeof noteAttachments.$inferSelect;
export type RssFolderRow = typeof rssFolders.$inferSelect;
export type RssFeedRow = typeof rssFeeds.$inferSelect;
export type RssItemRow = typeof rssItems.$inferSelect;

// ==============================================
// Phase 4: Files (Drive)
// ==============================================

export const driveItems = sqliteTable(
  "drive_items",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    parentId: text("parent_id"),
    kind: text("kind", { enum: ["file", "folder"] }).notNull(),
    name: text("name").notNull(),
    contentType: text("content_type").notNull().default("application/octet-stream"),
    sizeBytes: integer("size_bytes").notNull().default(0),
    blobKey: text("blob_key"),
    shareToken: text("share_token").unique(),
    sharePasswordHash: text("share_password_hash"),
    shareExpiresAt: integer("share_expires_at"),
    trashedAt: integer("trashed_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    index("idx_drive_items_user_parent").on(t.userId, t.parentId),
    index("idx_drive_items_user_trashed").on(t.userId, t.trashedAt),
  ],
);

export type DriveItemRow = typeof driveItems.$inferSelect;
