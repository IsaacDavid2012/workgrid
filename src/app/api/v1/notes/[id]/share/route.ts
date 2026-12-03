import { and, eq } from "drizzle-orm";
import { getDb } from "@/db/index";
import { notes } from "@/db/schema";
import { getConfig } from "@/lib/config";
import { randomToken } from "@/lib/crypto";
import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "notes:write" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const note = db
    .select()
    .from(notes)
    .where(and(eq(notes.id, id), eq(notes.userId, auth.ctx.user.id)))
    .get();
  if (!note) return apiError(404, "NOT_FOUND", "Note not found");

  let expiresInDays: number | null = null;
  try {
    const body = (await req.json()) as { expiresInDays?: number | null };
    if (body.expiresInDays && body.expiresInDays > 0) expiresInDays = body.expiresInDays;
  } catch {
    // optional body
  }

  const shareToken = note.shareToken || randomToken(18);
  const shareExpiresAt = expiresInDays
    ? Date.now() + expiresInDays * 24 * 60 * 60 * 1000
    : null;

  db.update(notes)
    .set({ shareToken, shareExpiresAt, updatedAt: Date.now() })
    .where(eq(notes.id, id))
    .run();

  return apiOk({
    shareToken,
    shareUrl: `${getConfig().appUrl}/n/${shareToken}`,
    shareExpiresAt,
  });
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "notes:write" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const res = db
    .update(notes)
    .set({ shareToken: null, shareExpiresAt: null, updatedAt: Date.now() })
    .where(and(eq(notes.id, id), eq(notes.userId, auth.ctx.user.id)))
    .run();
  if (res.changes === 0) return apiError(404, "NOT_FOUND", "Note not found");
  return apiOk({ shared: false });
}
