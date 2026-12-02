import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { getDb } from "../../db/index";
import { messages } from "../../db/schema";
import { newId } from "../../lib/id";

const SUBJECT_PREFIX_RE = /^(?:(?:re|fwd|fw|aw|sv|vs)\s*(?:\[\d+\])?:\s*)+/i;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export function normalizeSubject(subject: string): string {
  return subject.replace(SUBJECT_PREFIX_RE, "").trim().toLowerCase();
}

export function cleanMessageId(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^<|>$/g, "").trim();
  return trimmed || null;
}

export function parseReferences(raw: string | string[] | undefined | null): string[] {
  if (!raw) return [];
  const text = Array.isArray(raw) ? raw.join(" ") : raw;
  const matches = text.match(/<[^>]+>/g);
  if (matches) {
    return matches.map((m) => m.slice(1, -1).trim()).filter(Boolean);
  }
  return text
    .split(/\s+/)
    .map((s) => s.replace(/^<|>$/g, "").trim())
    .filter(Boolean);
}

/**
 * Resolves a thread_id for a message inside a mailbox:
 * 1. Matches `inReplyTo` or any ID in `references` against existing `providerMessageId`.
 * 2. Fallback: matches normalized `subject` within the last 30 days.
 * 3. Otherwise generates a new `thr_...` ID.
 */
export function resolveThreadId(params: {
  mailboxId: string;
  inReplyTo?: string | null;
  references?: string[];
  subject?: string;
}): string {
  const db = getDb();
  const lookupIds = new Set<string>();
  const cleanedReply = cleanMessageId(params.inReplyTo);
  if (cleanedReply) lookupIds.add(cleanedReply);
  for (const ref of params.references ?? []) {
    const cleaned = cleanMessageId(ref);
    if (cleaned) lookupIds.add(cleaned);
  }

  if (lookupIds.size > 0) {
    const match = db
      .select({ threadId: messages.threadId })
      .from(messages)
      .where(
        and(
          eq(messages.mailboxId, params.mailboxId),
          inArray(messages.providerMessageId, Array.from(lookupIds)),
        ),
      )
      .orderBy(desc(messages.createdAt))
      .limit(1)
      .get();

    if (match) return match.threadId;
  }

  const normSubj = normalizeSubject(params.subject || "");
  if (normSubj.length >= 3) {
    const cutoff = Date.now() - THIRTY_DAYS_MS;
    const recent = db
      .select({ threadId: messages.threadId, subject: messages.subject })
      .from(messages)
      .where(and(eq(messages.mailboxId, params.mailboxId), gte(messages.createdAt, cutoff)))
      .orderBy(desc(messages.createdAt))
      .limit(100)
      .all();

    for (const row of recent) {
      if (normalizeSubject(row.subject) === normSubj) {
        return row.threadId;
      }
    }
  }

  return newId("thr");
}
