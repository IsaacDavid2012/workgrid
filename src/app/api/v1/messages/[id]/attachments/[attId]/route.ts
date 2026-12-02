import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db/index";
import { messageAttachments, messages } from "@/db/schema";
import { apiError } from "@/lib/http";
import { blobStorage } from "@/lib/storage";
import { authenticateRequest } from "@/modules/auth/guard";
import { getAuthorizedMailbox } from "@/modules/mail/access";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string; attId: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "mail:read" });
  if (!auth.ok) return auth.response;

  const { id, attId } = await context.params;
  const db = getDb();
  const msg = db.select().from(messages).where(eq(messages.id, id)).get();
  if (!msg) return apiError(404, "NOT_FOUND", "Message not found");

  const mbx = getAuthorizedMailbox(auth.ctx, msg.mailboxId);
  if (!mbx) return apiError(404, "NOT_FOUND", "Message not found");

  const att = db
    .select()
    .from(messageAttachments)
    .where(and(eq(messageAttachments.id, attId), eq(messageAttachments.messageId, id)))
    .get();
  if (!att) return apiError(404, "NOT_FOUND", "Attachment not found");

  const data = await blobStorage.get(att.blobKey);
  if (!data) return apiError(404, "NOT_FOUND", "Attachment blob missing");

  const safeName = att.filename.replace(/["\r\n\\]/g, "_");
  return new NextResponse(new Uint8Array(data), {
    status: 200,
    headers: {
      "Content-Type": att.contentType || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${safeName}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
