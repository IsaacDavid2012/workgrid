import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { getAuthorizedMailbox, listUserMailboxes } from "@/modules/mail/access";
import { searchMailboxMessages } from "@/modules/mail/search";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "mail:read" });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  let mailboxId = url.searchParams.get("mailboxId") || "";
  if (!mailboxId) {
    const first = listUserMailboxes(auth.ctx)[0];
    if (!first) return apiOk({ items: [], nextCursor: null });
    mailboxId = first.mailbox.id;
  } else {
    const allowed = getAuthorizedMailbox(auth.ctx, mailboxId);
    if (!allowed) return apiError(404, "NOT_FOUND", "Mailbox not found");
  }

  const status = url.searchParams.get("status") || undefined;
  const folderId = url.searchParams.get("folderId") || url.searchParams.get("folder") || undefined;
  const query = url.searchParams.get("q") || undefined;
  const limit = Number(url.searchParams.get("limit") || 50);
  const cursorRaw = url.searchParams.get("cursor");
  const cursorCreatedAt = cursorRaw ? Number(cursorRaw) : undefined;

  const result = searchMailboxMessages({
    mailboxId,
    status,
    folderId,
    query,
    limit,
    cursorCreatedAt: Number.isFinite(cursorCreatedAt) ? cursorCreatedAt : undefined,
  });

  return apiOk(result);
}
