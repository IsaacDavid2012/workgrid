import { getSqlite } from "../../db/index";

export interface ParsedSearchQuery {
  ftsTerms: string[];
  from?: string;
  to?: string;
  subject?: string;
  hasAttachment?: boolean;
  isUnread?: boolean;
  isStarred?: boolean;
}

/**
 * Parses Gmail/Fastmail-style search operators:
 *   from:alice@example.com to:bob has:attachment is:unread is:starred subject:invoice hello world
 */
export function parseSearchQuery(rawQuery: string): ParsedSearchQuery {
  const result: ParsedSearchQuery = { ftsTerms: [] };
  const tokens = rawQuery.match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];

  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (lower.startsWith("from:")) {
      result.from = token.slice(5).replace(/^"|"$/g, "");
    } else if (lower.startsWith("to:")) {
      result.to = token.slice(3).replace(/^"|"$/g, "");
    } else if (lower.startsWith("subject:")) {
      result.subject = token.slice(8).replace(/^"|"$/g, "");
    } else if (lower === "has:attachment") {
      result.hasAttachment = true;
    } else if (lower === "is:unread") {
      result.isUnread = true;
    } else if (lower === "is:read") {
      result.isUnread = false;
    } else if (lower === "is:starred") {
      result.isStarred = true;
    } else {
      const cleaned = token.replace(/^"|"$/g, "").replace(/"/g, '""').trim();
      if (cleaned) result.ftsTerms.push(`"${cleaned}"*`);
    }
  }

  return result;
}

export interface SearchMessagesParams {
  mailboxId: string;
  status?: string;
  folderId?: string;
  query?: string;
  limit?: number;
  cursorCreatedAt?: number;
}

export interface MessageListRow {
  id: string;
  mailboxId: string;
  direction: string;
  status: string;
  folderId: string | null;
  threadId: string;
  fromAddr: string;
  toAddr: string;
  subject: string;
  snippet: string;
  isRead: boolean;
  isStarred: boolean;
  spamScore: number;
  spamVerdict: string;
  scheduledAt: number | null;
  createdAt: number;
  attachmentCount: number;
}

export function searchMailboxMessages(params: SearchMessagesParams): {
  items: MessageListRow[];
  nextCursor: string | null;
} {
  const sqlite = getSqlite();
  const limit = Math.min(100, Math.max(1, params.limit ?? 50));
  const parsed = params.query ? parseSearchQuery(params.query) : { ftsTerms: [] };

  const joins: string[] = [];
  const where: string[] = ["m.mailbox_id = ?"];
  const args: unknown[] = [params.mailboxId];

  if (parsed.ftsTerms.length > 0) {
    joins.push("INNER JOIN messages_fts fts ON fts.rowid = m.rowid");
    where.push("messages_fts MATCH ?");
    args.push(parsed.ftsTerms.join(" AND "));
  }

  if (params.folderId) {
    where.push("m.folder_id = ?");
    args.push(params.folderId);
  } else if (params.status) {
    where.push("m.status = ?");
    args.push(params.status);
  } else if (!params.query) {
    // Default inbox view: received messages not in trash/spam/archived
    where.push("m.status = 'received'");
  }

  if (parsed.from) {
    where.push("LOWER(m.from_addr) LIKE ?");
    args.push(`%${parsed.from.toLowerCase()}%`);
  }
  if (parsed.to) {
    where.push("LOWER(m.to_addr) LIKE ?");
    args.push(`%${parsed.to.toLowerCase()}%`);
  }
  if (parsed.subject) {
    where.push("LOWER(m.subject) LIKE ?");
    args.push(`%${parsed.subject.toLowerCase()}%`);
  }
  if (parsed.isUnread === true) {
    where.push("m.is_read = 0");
  } else if (parsed.isUnread === false) {
    where.push("m.is_read = 1");
  }
  if (parsed.isStarred === true) {
    where.push("m.is_starred = 1");
  }
  if (parsed.hasAttachment) {
    where.push("EXISTS (SELECT 1 FROM message_attachments a WHERE a.message_id = m.id)");
  }
  if (params.cursorCreatedAt !== undefined) {
    where.push("m.created_at < ?");
    args.push(params.cursorCreatedAt);
  }

  const sqlQuery = `
    SELECT
      m.id,
      m.mailbox_id AS mailboxId,
      m.direction,
      m.status,
      m.folder_id AS folderId,
      m.thread_id AS threadId,
      m.from_addr AS fromAddr,
      m.to_addr AS toAddr,
      m.subject,
      m.snippet,
      m.is_read AS isRead,
      m.is_starred AS isStarred,
      m.spam_score AS spamScore,
      m.spam_verdict AS spamVerdict,
      m.scheduled_at AS scheduledAt,
      m.created_at AS createdAt,
      (SELECT COUNT(*) FROM message_attachments a WHERE a.message_id = m.id) AS attachmentCount
    FROM messages m
    ${joins.join("\n")}
    WHERE ${where.join(" AND ")}
    ORDER BY m.created_at DESC
    LIMIT ?
  `;
  args.push(limit + 1);

  const rows = sqlite.prepare(sqlQuery).all(...args) as Array<
    Omit<MessageListRow, "isRead" | "isStarred"> & { isRead: number; isStarred: number }
  >;

  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;
  const items: MessageListRow[] = slice.map((r) => ({
    ...r,
    isRead: Boolean(r.isRead),
    isStarred: Boolean(r.isStarred),
  }));

  const nextCursor = hasMore && items.length > 0 ? String(items[items.length - 1]!.createdAt) : null;
  return { items, nextCursor };
}
