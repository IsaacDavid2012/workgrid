import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { notes, noteTagLinks, noteTags } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { newId } from "@/lib/id";
import { authenticateRequest } from "@/modules/auth/guard";
import { searchNotesForUser } from "@/modules/notes/service";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "notes:read" });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const folderId = url.searchParams.get("folderId") || undefined;
  const tagName = url.searchParams.get("tag") || undefined;
  const query = url.searchParams.get("q") || undefined;
  const pinned = url.searchParams.get("pinned") === "true" ? true : undefined;
  const archived =
    url.searchParams.get("archived") === "true"
      ? true
      : url.searchParams.get("archived") === "false"
        ? false
        : undefined;
  const trashed = url.searchParams.get("trashed") === "true";

  const items = searchNotesForUser({
    userId: auth.ctx.user.id,
    folderId,
    tagName,
    query,
    pinned,
    archived,
    trashed,
  });

  return apiOk({ items });
}

const CreateNoteSchema = z.object({
  title: z.string().max(200).optional().default("Untitled"),
  contentMd: z.string().max(500_000).optional().default(""),
  folderId: z.string().nullable().optional(),
  sourceUrl: z.string().max(1000).nullable().optional(),
  tags: z.array(z.string().min(1).max(40)).max(20).optional().default([]),
});

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "notes:write" });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const parsed = CreateNoteSchema.safeParse(body);
  if (!parsed.success) return apiError(400, "VALIDATION_ERROR", "Invalid note input");

  const db = getDb();
  const now = Date.now();
  const noteId = newId("nte");

  const row = {
    id: noteId,
    userId: auth.ctx.user.id,
    folderId: parsed.data.folderId ?? null,
    title: parsed.data.title.trim() || "Untitled",
    contentMd: parsed.data.contentMd,
    isPinned: false,
    isArchived: false,
    isTrashed: false,
    sourceUrl: parsed.data.sourceUrl ?? null,
    sourceRssItemId: null,
    shareToken: null,
    shareExpiresAt: null,
    createdAt: now,
    updatedAt: now,
  };

  db.insert(notes).values(row).run();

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
    db.insert(noteTagLinks).values({ noteId, tagId: tag.id }).onConflictDoNothing().run();
  }

  return apiOk({ note: row }, 201);
}
