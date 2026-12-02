import { and, eq, or } from "drizzle-orm";
import { getDb } from "../../db/index";
import { domains, mailboxes, mailboxMembers, type DomainRow, type MailboxRow } from "../../db/schema";
import type { AuthContext } from "../auth/guard";

export interface MailboxWithDomain {
  mailbox: MailboxRow;
  domain: DomainRow;
  address: string;
  memberRole: "owner" | "editor" | "viewer";
}

export function listUserMailboxes(ctx: AuthContext): MailboxWithDomain[] {
  const db = getDb();

  // Check API key mailbox restriction if present
  const allowedIds: Set<string> | null =
    ctx.authType === "api_key" && ctx.apiKey?.mailboxIdsJson
      ? new Set(JSON.parse(ctx.apiKey.mailboxIdsJson) as string[])
      : null;

  const owned = db
    .select({ mailbox: mailboxes, domain: domains })
    .from(mailboxes)
    .innerJoin(domains, eq(mailboxes.domainId, domains.id))
    .where(eq(mailboxes.ownerUserId, ctx.user.id))
    .all();

  const shared = db
    .select({
      mailbox: mailboxes,
      domain: domains,
      role: mailboxMembers.role,
    })
    .from(mailboxMembers)
    .innerJoin(mailboxes, eq(mailboxMembers.mailboxId, mailboxes.id))
    .innerJoin(domains, eq(mailboxes.domainId, domains.id))
    .where(eq(mailboxMembers.userId, ctx.user.id))
    .all();

  const byId = new Map<string, MailboxWithDomain>();

  for (const row of owned) {
    if (allowedIds && !allowedIds.has(row.mailbox.id)) continue;
    byId.set(row.mailbox.id, {
      mailbox: row.mailbox,
      domain: row.domain,
      address: `${row.mailbox.localPart}@${row.domain.hostname}`,
      memberRole: "owner",
    });
  }

  for (const row of shared) {
    if (byId.has(row.mailbox.id)) continue;
    if (allowedIds && !allowedIds.has(row.mailbox.id)) continue;
    byId.set(row.mailbox.id, {
      mailbox: row.mailbox,
      domain: row.domain,
      address: `${row.mailbox.localPart}@${row.domain.hostname}`,
      memberRole: row.role,
    });
  }

  return Array.from(byId.values());
}

export function getAuthorizedMailbox(
  ctx: AuthContext,
  mailboxId: string,
  requireWrite = false,
): MailboxWithDomain | null {
  if (ctx.authType === "api_key" && ctx.apiKey?.mailboxIdsJson) {
    const allowed = JSON.parse(ctx.apiKey.mailboxIdsJson) as string[];
    if (!allowed.includes(mailboxId)) return null;
  }

  const db = getDb();
  const row = db
    .select({ mailbox: mailboxes, domain: domains })
    .from(mailboxes)
    .innerJoin(domains, eq(mailboxes.domainId, domains.id))
    .where(eq(mailboxes.id, mailboxId))
    .get();

  if (!row) return null;

  if (row.mailbox.ownerUserId === ctx.user.id || ctx.user.role === "admin") {
    return {
      mailbox: row.mailbox,
      domain: row.domain,
      address: `${row.mailbox.localPart}@${row.domain.hostname}`,
      memberRole: "owner",
    };
  }

  const member = db
    .select()
    .from(mailboxMembers)
    .where(and(eq(mailboxMembers.mailboxId, mailboxId), eq(mailboxMembers.userId, ctx.user.id)))
    .get();

  if (!member) return null;
  if (requireWrite && member.role === "viewer") return null;

  return {
    mailbox: row.mailbox,
    domain: row.domain,
    address: `${row.mailbox.localPart}@${row.domain.hostname}`,
    memberRole: member.role,
  };
}

export function userCanAccessMailbox(userId: string, mailboxId: string): boolean {
  const db = getDb();
  const mbx = db
    .select({ id: mailboxes.id })
    .from(mailboxes)
    .leftJoin(mailboxMembers, eq(mailboxes.id, mailboxMembers.mailboxId))
    .where(
      and(
        eq(mailboxes.id, mailboxId),
        or(eq(mailboxes.ownerUserId, userId), eq(mailboxMembers.userId, userId)),
      ),
    )
    .get();
  return Boolean(mbx);
}
