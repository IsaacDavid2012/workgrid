import { apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { listUserMailboxes } from "@/modules/mail/access";
import { searchMailboxMessages } from "@/modules/mail/search";
import { searchNotesForUser } from "@/modules/notes/service";
import { searchRssItemsForUser } from "@/modules/rss/service";

export const dynamic = "force-dynamic";

/**
 * Global FTS5 search endpoint powering the Cmd/Ctrl+K Command Palette
 * across Notes, RSS Articles, and Mail.
 */
export function GET(req: Request) {
  const auth = authenticateRequest(req);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const q = (url.searchParams.get("q") || "").trim();
  if (q.length < 2) {
    return apiOk({ notes: [], rss: [], mail: [] });
  }

  const noteHits = searchNotesForUser({
    userId: auth.ctx.user.id,
    query: q,
    limit: 5,
  }).map((n) => ({
    id: n.id,
    title: n.title,
    snippet: n.snippet,
    href: `/notes?id=${n.id}`,
  }));

  const rssHits = searchRssItemsForUser({
    userId: auth.ctx.user.id,
    query: q,
    limit: 5,
  }).items.map((r) => ({
    id: r.id,
    title: r.title,
    feedTitle: r.feedTitle,
    href: `/rss?item=${r.id}`,
  }));

  const mailboxes = listUserMailboxes(auth.ctx);
  const mailHits = mailboxes.slice(0, 2).flatMap((mbx) =>
    searchMailboxMessages({
      mailboxId: mbx.mailbox.id,
      query: q,
      limit: 5,
    }).items.map((m) => ({
      id: m.id,
      title: m.subject || "(no subject)",
      fromAddr: m.fromAddr,
      href: `/mail`,
    })),
  );

  return apiOk({
    notes: noteHits,
    rss: rssHits,
    mail: mailHits.slice(0, 5),
  });
}
