import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { messages } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { getAuthorizedMailbox } from "@/modules/mail/access";

export const dynamic = "force-dynamic";

const BulkSchema = z.object({
  mailboxId: z.string().min(1),
  messageIds: z.array(z.string().min(1)).min(1).max(200),
  action: z.enum(["mark_read", "mark_unread", "archive", "move", "trash", "delete"]),
  folderId: z.string().nullable().optional(),
});

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "mail:write" });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = BulkSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", "Invalid bulk action payload");
  }

  const mbx = getAuthorizedMailbox(auth.ctx, parsed.data.mailboxId, true);
  if (!mbx) return apiError(403, "FORBIDDEN", "No write access to this mailbox");

  const db = getDb();
  const filter = and(
    eq(messages.mailboxId, parsed.data.mailboxId),
    inArray(messages.id, parsed.data.messageIds),
  );

  let affected = 0;
  switch (parsed.data.action) {
    case "mark_read":
      affected = db.update(messages).set({ isRead: true }).where(filter).run().changes;
      break;
    case "mark_unread":
      affected = db.update(messages).set({ isRead: false }).where(filter).run().changes;
      break;
    case "archive":
      affected = db
        .update(messages)
        .set({ status: "archived", folderId: null })
        .where(filter)
        .run().changes;
      break;
    case "move":
      affected = db
        .update(messages)
        .set({ folderId: parsed.data.folderId ?? null, status: "received" })
        .where(filter)
        .run().changes;
      break;
    case "trash":
      affected = db
        .update(messages)
        .set({ status: "trash", trashedAt: Date.now() })
        .where(filter)
        .run().changes;
      break;
    case "delete":
      affected = db.delete(messages).where(filter).run().changes;
      break;
  }

  return apiOk({ ok: true, affected });
}
