import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { noteAttachments, notes, noteTagLinks, noteTags } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { newId } from "@/lib/id";
import { authenticateRequest } from "@/modules/auth/guard";
import { extractWikiLinks, renderSafeMarkdown } from "@/modules/notes/markdown";
import { getBacklinksForNote, maybeSnapshotRevision } from "@/modules/notes/service";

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

  const tags = db
    .select({ id: noteTags.id, name: noteTags.name, color: noteTags.color })
    .from(noteTagLinks)
    .innerJoin(noteTags, eq(noteTagLinks.tagId, noteTags.id))
    .where(eq(noteTagLinks.noteId, note.id))
    .all();

  const attachments = db
    .select({
      id: noteAttachments.id,
      filename: noteAttachments.filename,
      contentType: noteAttachments.contentType,
      sizeBytes: noteAttachments.sizeBytes,
      createdAt: noteAttachments.createdAt,
    })
    .from(noteAttachments)
    .where(eq(noteAttachments.noteId, note.id))
    .all();

  const backlinks = getBacklinksForNote(auth.ctx.user.id, note.title, note.id);
  const wikiLinks = extractWikiLinks(note.contentMd);
  const renderedHtml = renderSafeMarkdown(note.contentMd);

  return apiOk({
    note: {
      ...note,
      tags,
      attachments,
      backlinks,
      wikiLinks,
      renderedHtml,
    },
  });
}

const PatchNoteSchema = z.object({
  title: z.string().max(200).optional(),
  contentMd: z.string().max(500_000).optional(),
  folderId: z.string().nullable().optional(),
  isPinned: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  isTrashed: z.boolean().optional(),
  tags: z.array(z.string().min(1).max(40)).max(20).optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "notes:write" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const existing = db
    .select()
    .from(notes)
    .where(and(eq(notes.id, id), eq(notes.userId, auth.ctx.user.id)))
    .get();
  if (!existing) return apiError(404, "NOT_FOUND", "Note not found");

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }
  const parsed = PatchNoteSchema.safeParse(body);
  if (!parsed.success) return apiError(400, "VALIDATION_ERROR", "Invalid note update");

  // Snapshot revision before updating content
  if (parsed.data.contentMd !== undefined && parsed.data.contentMd !== existing.contentMd) {
    maybeSnapshotRevision(existing);
  }

  const updates: Partial<typeof notes.$inferInsert> = { updatedAt: Date.now() };
  if (parsed.data.title !== undefined) updates.title = parsed.data.title.trim() || "Untitled";
  if (parsed.data.contentMd !== undefined) updates.contentMd = parsed.data.contentMd;
  if (parsed.data.folderId !== undefined) updates.folderId = parsed.data.folderId;
  if (parsed.data.isPinned !== undefined) updates.isPinned = parsed.data.isPinned;
  if (parsed.data.isArchived !== undefined) updates.isArchived = parsed.data.isArchived;
  if (parsed.data.isTrashed !== undefined) updates.isTrashed = parsed.data.isTrashed;

  db.update(notes).set(updates).where(eq(notes.id, id)).run();

  if (parsed.data.tags !== undefined) {
    db.delete(noteTagLinks).where(eq(noteTagLinks.noteId, id)).run();
    for (const rawTag of parsed.data.tags) {
      const clean = rawTag.replace(/^#/, "").trim().toLowerCase();
      if (!clean) continue;
      let tag = db
        .select()
        .from(noteTags)
        .where(and(eq(noteTags.userId, auth.ctx.user.id), eq(noteTags.name, clean)))
        .get();
      if (!tag) {
        tag = { id: newId("tag"), userId: auth.ctx.user.id, name: clean, color: "#2563eb" };
        db.insert(noteTags).values(tag).run();
      }
      db.insert(noteTagLinks).values({ noteId: id, tagId: tag.id }).onConflictDoNothing().run();
    }
  }

  return apiOk({ ok: true, updatedAt: updates.updatedAt });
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
    .delete(notes)
    .where(and(eq(notes.id, id), eq(notes.userId, auth.ctx.user.id)))
    .run();
  if (res.changes === 0) return apiError(404, "NOT_FOUND", "Note not found");
  return apiOk({ deleted: true });
}
