import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { messageAttachments, messages } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { getAuthorizedMailbox } from "@/modules/mail/access";
import { buildSandboxedEmailSrcDoc, sanitizeEmailHtml } from "@/modules/mail/sanitize";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "mail:read" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const msg = db.select().from(messages).where(eq(messages.id, id)).get();
  if (!msg) return apiError(404, "NOT_FOUND", "Message not found");

  const mbx = getAuthorizedMailbox(auth.ctx, msg.mailboxId);
  if (!mbx) return apiError(404, "NOT_FOUND", "Message not found");

  const url = new URL(req.url);
  const allowRemoteImages = url.searchParams.get("remoteImages") === "1";

  const sanitized = sanitizeEmailHtml(msg.htmlBody, { allowRemoteImages });
  const attachments = db
    .select({
      id: messageAttachments.id,
      filename: messageAttachments.filename,
      contentType: messageAttachments.contentType,
      sizeBytes: messageAttachments.sizeBytes,
      disposition: messageAttachments.disposition,
    })
    .from(messageAttachments)
    .where(eq(messageAttachments.messageId, msg.id))
    .all();

  return apiOk({
    message: {
      id: msg.id,
      mailboxId: msg.mailboxId,
      direction: msg.direction,
      status: msg.status,
      folderId: msg.folderId,
      threadId: msg.threadId,
      providerMessageId: msg.providerMessageId,
      inReplyTo: msg.inReplyTo,
      references: JSON.parse(msg.referencesJson) as string[],
      fromAddr: msg.fromAddr,
      toAddr: msg.toAddr,
      ccAddr: msg.ccAddr,
      replyTo: msg.replyTo,
      subject: msg.subject,
      snippet: msg.snippet,
      textBody: msg.textBody,
      sanitizedHtml: sanitized.html,
      sandboxSrcDoc: sanitized.html ? buildSandboxedEmailSrcDoc(sanitized.html) : "",
      hasRemoteImages: sanitized.hasRemoteImages,
      isRead: msg.isRead,
      isStarred: msg.isStarred,
      snoozedUntil: msg.snoozedUntil,
      spamScore: msg.spamScore,
      spamVerdict: msg.spamVerdict,
      spamSignals: JSON.parse(msg.spamSignalsJson) as string[],
      scheduledAt: msg.scheduledAt,
      createdAt: msg.createdAt,
      attachments,
    },
  });
}

const PatchMessageSchema = z.object({
  isRead: z.boolean().optional(),
  isStarred: z.boolean().optional(),
  folderId: z.string().nullable().optional(),
  status: z.enum(["received", "sent", "draft", "scheduled", "spam", "trash", "archived"]).optional(),
  snoozedUntil: z.number().int().nullable().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "mail:write" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const msg = db.select().from(messages).where(eq(messages.id, id)).get();
  if (!msg) return apiError(404, "NOT_FOUND", "Message not found");

  const mbx = getAuthorizedMailbox(auth.ctx, msg.mailboxId, true);
  if (!mbx) return apiError(403, "FORBIDDEN", "No write access to this mailbox");

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = PatchMessageSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", "Invalid message update");
  }

  const updates: Partial<typeof messages.$inferInsert> = {};
  if (parsed.data.isRead !== undefined) updates.isRead = parsed.data.isRead;
  if (parsed.data.isStarred !== undefined) updates.isStarred = parsed.data.isStarred;
  if (parsed.data.folderId !== undefined) updates.folderId = parsed.data.folderId;
  if (parsed.data.snoozedUntil !== undefined) updates.snoozedUntil = parsed.data.snoozedUntil;
  if (parsed.data.status !== undefined) {
    updates.status = parsed.data.status;
    updates.trashedAt = parsed.data.status === "trash" ? Date.now() : null;
  }

  db.update(messages).set(updates).where(eq(messages.id, id)).run();
  return apiOk({ ok: true });
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "mail:write" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const msg = db.select().from(messages).where(eq(messages.id, id)).get();
  if (!msg) return apiError(404, "NOT_FOUND", "Message not found");

  const mbx = getAuthorizedMailbox(auth.ctx, msg.mailboxId, true);
  if (!mbx) return apiError(403, "FORBIDDEN", "No write access to this mailbox");

  db.delete(messages).where(eq(messages.id, id)).run();
  return apiOk({ deleted: true });
}
