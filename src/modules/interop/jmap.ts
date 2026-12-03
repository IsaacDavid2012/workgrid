import { desc, eq, inArray } from "drizzle-orm";
import { getDb } from "../../db/index";
import { messages } from "../../db/schema";
import { getConfig } from "../../lib/config";
import type { AuthContext } from "../auth/guard";
import { listUserMailboxes } from "../mail/access";

export function buildJmapSession(ctx: AuthContext) {
  const { appUrl } = getConfig();
  const accountId = ctx.user.id;
  return {
    capabilities: {
      "urn:ietf:params:jmap:core": {
        maxSizeUpload: 40 * 1024 * 1024,
        maxConcurrentUpload: 4,
        maxSizeRequest: 10 * 1024 * 1024,
        maxConcurrentRequests: 4,
        maxCallsInRequest: 16,
        maxObjectsInGet: 200,
        maxObjectsInSet: 100,
        collationAlgorithms: ["i;unicode-casemap"],
      },
      "urn:ietf:params:jmap:mail": {
        maxMailboxesPerEmail: 1,
        maxMailboxDepth: 4,
        maxSizeMailboxName: 64,
        maxSizeAttachmentsPerEmail: 40 * 1024 * 1024,
        emailQuerySortOptions: ["receivedAt"],
        mayCreateTopLevelMailbox: true,
      },
    },
    accounts: {
      [accountId]: {
        name: ctx.user.email,
        isPersonal: true,
        isReadOnly: false,
        accountCapabilities: {
          "urn:ietf:params:jmap:mail": {},
        },
      },
    },
    primaryAccounts: {
      "urn:ietf:params:jmap:mail": accountId,
    },
    username: ctx.user.email,
    apiUrl: `${appUrl}/api/jmap`,
    downloadUrl: `${appUrl}/api/v1/messages/{blobId}`,
    uploadUrl: `${appUrl}/api/v1/files/upload`,
    eventSourceUrl: `${appUrl}/api/ws`,
    state: "1",
  };
}

export type JmapMethodCall = [string, Record<string, unknown>, string];

export function executeJmapRequest(
  ctx: AuthContext,
  body: { using?: string[]; methodCalls?: JmapMethodCall[] },
) {
  const calls = Array.isArray(body.methodCalls) ? body.methodCalls.slice(0, 16) : [];
  const methodResponses: JmapMethodCall[] = [];
  const db = getDb();
  const userMailboxes = listUserMailboxes(ctx);
  const mailboxIds = userMailboxes.map((m) => m.mailbox.id);

  for (const [method, args, callId] of calls) {
    const accountId = String(args.accountId || ctx.user.id);

    if (method === "Mailbox/get") {
      const list = userMailboxes.map((m) => ({
        id: m.mailbox.id,
        name: m.mailbox.displayName || m.address,
        role: "inbox",
        totalEmails: 0,
        unreadEmails: 0,
      }));
      methodResponses.push([
        "Mailbox/get",
        { accountId, state: "1", list, notFound: [] },
        callId,
      ]);
      continue;
    }

    if (method === "Email/query") {
      if (mailboxIds.length === 0) {
        methodResponses.push([
          "Email/query",
          { accountId, queryState: "1", canCalculateChanges: false, position: 0, ids: [] },
          callId,
        ]);
        continue;
      }
      const limit = Math.min(200, Math.max(1, Number(args.limit || 50)));
      const rows = db
        .select({ id: messages.id })
        .from(messages)
        .where(inArray(messages.mailboxId, mailboxIds))
        .orderBy(desc(messages.createdAt))
        .limit(limit)
        .all();

      methodResponses.push([
        "Email/query",
        {
          accountId,
          queryState: "1",
          canCalculateChanges: false,
          position: 0,
          ids: rows.map((r) => r.id),
        },
        callId,
      ]);
      continue;
    }

    if (method === "Email/get") {
      const ids = Array.isArray(args.ids) ? (args.ids as string[]).slice(0, 200) : [];
      const rows =
        ids.length > 0 && mailboxIds.length > 0
          ? db
              .select()
              .from(messages)
              .where(inArray(messages.id, ids))
              .all()
              .filter((r) => mailboxIds.includes(r.mailboxId))
          : [];

      const foundSet = new Set(rows.map((r) => r.id));
      const notFound = ids.filter((id) => !foundSet.has(id));
      const list = rows.map((r) => ({
        id: r.id,
        threadId: r.threadId,
        mailboxIds: { [r.mailboxId]: true },
        from: [{ email: r.fromAddr }],
        to: [{ email: r.toAddr }],
        subject: r.subject,
        preview: r.snippet,
        receivedAt: new Date(r.createdAt).toISOString(),
        keywords: {
          ...(r.isRead ? { $seen: true } : {}),
          ...(r.isStarred ? { $flagged: true } : {}),
        },
      }));

      methodResponses.push(["Email/get", { accountId, state: "1", list, notFound }, callId]);
      continue;
    }

    methodResponses.push(["error", { type: "unknownMethod" }, callId]);
  }

  return {
    methodResponses,
    sessionState: "1",
  };
}
