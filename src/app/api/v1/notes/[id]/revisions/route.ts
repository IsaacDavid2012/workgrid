import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { noteRevisions, notes } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { maybeSnapshotRevision } from "@/modules/notes/service";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "notes:read" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const note = db
    .select()
    .from(notes)
    .where(and(eq(notes.id, id), eq(notes.userId, auth.ctx.user.id)))
    .get();
  if (!note) return apiError(404, "NOT_FOUND", "Note not found");

  const items = db
    .select()
    .from(noteRevisions)
    .where(eq(noteRevisions.noteId, id))
    .orderBy(desc(noteRevisions.createdAt))
    .limit(50)
    .all();

  return apiOk({ items });
}

const RestoreSchema = z.object({ revisionId: z.string().min(1) });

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

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }
  const parsed = RestoreSchema.safeParse(body);
  if (!parsed.success) return apiError(400, "VALIDATION_ERROR", "revisionId is required");

  const rev = db
    .select()
    .from(noteRevisions)
    .where(and(eq(noteRevisions.id, parsed.data.revisionId), eq(noteRevisions.noteId, id)))
    .get();
  if (!rev) return apiError(404, "NOT_FOUND", "Revision not found");

  maybeSnapshotRevision(note, true);

  db.update(notes)
    .set({ title: rev.title, contentMd: rev.contentMd, updatedAt: Date.now() })
    .where(eq(notes.id, id))
    .run();

  return apiOk({ restored: true, title: rev.title, contentMd: rev.contentMd });
}
