import { eq } from "drizzle-orm";
import { getDb } from "@/db/index";
import { messages, notes } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { newId } from "@/lib/id";
import { authenticateRequest } from "@/modules/auth/guard";
import { getAuthorizedMailbox } from "@/modules/mail/access";
import { htmlToMarkdown } from "@/modules/notes/markdown";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "notes:write" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const msg = db.select().from(messages).where(eq(messages.id, id)).get();
  if (!msg) return apiError(404, "NOT_FOUND", "Message not found");

  const mbx = getAuthorizedMailbox(auth.ctx, msg.mailboxId);
  if (!mbx) return apiError(404, "NOT_FOUND", "Message not found");

  const bodyMd = msg.textBody || htmlToMarkdown(msg.htmlBody);
  const contentMd = [
    `> **From:** ${msg.fromAddr}`,
    `> **To:** ${msg.toAddr}`,
    `> **Date:** ${new Date(msg.createdAt).toISOString()}`,
    "",
    bodyMd,
  ].join("\n");

  const now = Date.now();
  const noteId = newId("nte");
  db.insert(notes)
    .values({
      id: noteId,
      userId: auth.ctx.user.id,
      folderId: null,
      title: (msg.subject || "Saved Email").slice(0, 200),
      contentMd,
      isPinned: false,
      isArchived: false,
      isTrashed: false,
      sourceUrl: null,
      sourceRssItemId: null,
      shareToken: null,
      shareExpiresAt: null,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  return apiOk({ noteId, title: msg.subject || "Saved Email" }, 201);
}
