import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db/index";
import { messageAttachments, messages } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { getAuthorizedMailbox } from "@/modules/mail/access";
import { buildSandboxedEmailSrcDoc, sanitizeEmailHtml } from "@/modules/mail/sanitize";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ threadId: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "mail:read" });
  if (!auth.ok) return auth.response;

  const { threadId } = await context.params;
  const db = getDb();
  const rows = db
    .select()
    .from(messages)
    .where(eq(messages.threadId, threadId))
    .orderBy(asc(messages.createdAt))
    .all();

  if (rows.length === 0) {
    return apiError(404, "NOT_FOUND", "Thread not found");
  }

  const first = rows[0]!;
  const mbx = getAuthorizedMailbox(auth.ctx, first.mailboxId);
  if (!mbx) return apiError(404, "NOT_FOUND", "Thread not found");

  const url = new URL(req.url);
  const allowRemoteImages = url.searchParams.get("remoteImages") === "1";

  const items = rows.map((msg) => {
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

    return {
      id: msg.id,
      mailboxId: msg.mailboxId,
      direction: msg.direction,
      status: msg.status,
      threadId: msg.threadId,
      providerMessageId: msg.providerMessageId,
      inReplyTo: msg.inReplyTo,
      references: JSON.parse(msg.referencesJson) as string[],
      fromAddr: msg.fromAddr,
      toAddr: msg.toAddr,
      ccAddr: msg.ccAddr,
      replyTo: msg.replyTo,
      subject: msg.subject,
      textBody: msg.textBody,
      sanitizedHtml: sanitized.html,
      sandboxSrcDoc: sanitized.html ? buildSandboxedEmailSrcDoc(sanitized.html) : "",
      hasRemoteImages: sanitized.hasRemoteImages,
      isRead: msg.isRead,
      isStarred: msg.isStarred,
      spamScore: msg.spamScore,
      spamVerdict: msg.spamVerdict,
      spamSignals: JSON.parse(msg.spamSignalsJson) as string[],
      scheduledAt: msg.scheduledAt,
      createdAt: msg.createdAt,
      attachments,
    };
  });

  return apiOk({ threadId, items });
}
