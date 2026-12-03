import JSZip from "jszip";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { getDb, getSqlite } from "../../db/index";
import {
  noteFolders,
  noteRevisions,
  notes,
  noteTagLinks,
  noteTags,
  type NoteRow,
} from "../../db/schema";
import { newId } from "../../lib/id";

const REVISION_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_REVISIONS_PER_NOTE = 50;

export interface SearchNotesParams {
  userId: string;
  folderId?: string | null;
  tagName?: string;
  query?: string;
  pinned?: boolean;
  archived?: boolean;
  trashed?: boolean;
  limit?: number;
}

export interface NoteSummary {
  id: string;
  folderId: string | null;
  title: string;
  snippet: string;
  isPinned: boolean;
  isArchived: boolean;
  isTrashed: boolean;
  sourceUrl: string | null;
  shareToken: string | null;
  createdAt: number;
  updatedAt: number;
  tags: Array<{ id: string; name: string; color: string }>;
}

export function searchNotesForUser(params: SearchNotesParams): NoteSummary[] {
  const sqlite = getSqlite();
  const limit = Math.min(200, Math.max(1, params.limit ?? 100));

  const joins: string[] = [];
  const where: string[] = ["n.user_id = ?"];
  const args: unknown[] = [params.userId];

  if (params.query && params.query.trim()) {
    const terms = params.query
      .trim()
      .split(/\s+/)
      .map((t) => `"${t.replace(/"/g, '""')}"*`)
      .join(" AND ");
    joins.push("INNER JOIN notes_fts fts ON fts.rowid = n.rowid");
    where.push("notes_fts MATCH ?");
    args.push(terms);
  }

  if (params.tagName) {
    joins.push("INNER JOIN note_tag_links ntl ON ntl.note_id = n.id");
    joins.push("INNER JOIN note_tags nt ON nt.id = ntl.tag_id");
    where.push("LOWER(nt.name) = ?");
    args.push(params.tagName.toLowerCase());
  }

  if (params.folderId) {
    where.push("n.folder_id = ?");
    args.push(params.folderId);
  }

  if (params.trashed === true) {
    where.push("n.is_trashed = 1");
  } else {
    where.push("n.is_trashed = 0");
    if (params.archived === true) {
      where.push("n.is_archived = 1");
    } else if (params.archived === false || (!params.query && params.archived === undefined)) {
      where.push("n.is_archived = 0");
    }
  }

  if (params.pinned === true) {
    where.push("n.is_pinned = 1");
  }

  const sqlQuery = `
    SELECT
      n.id,
      n.folder_id AS folderId,
      n.title,
      SUBSTR(n.content_md, 1, 200) AS snippet,
      n.is_pinned AS isPinned,
      n.is_archived AS isArchived,
      n.is_trashed AS isTrashed,
      n.source_url AS sourceUrl,
      n.share_token AS shareToken,
      n.created_at AS createdAt,
      n.updated_at AS updatedAt
    FROM notes n
    ${joins.join("\n")}
    WHERE ${where.join(" AND ")}
    ORDER BY n.is_pinned DESC, n.updated_at DESC
    LIMIT ?
  `;
  args.push(limit);

  const rows = sqlite.prepare(sqlQuery).all(...args) as Array<{
    id: string;
    folderId: string | null;
    title: string;
    snippet: string;
    isPinned: number;
    isArchived: number;
    isTrashed: number;
    sourceUrl: string | null;
    shareToken: string | null;
    createdAt: number;
    updatedAt: number;
  }>;

  if (rows.length === 0) return [];

  const db = getDb();
  const noteIds = rows.map((r) => r.id);
  const tagLinks = db
    .select({
      noteId: noteTagLinks.noteId,
      id: noteTags.id,
      name: noteTags.name,
      color: noteTags.color,
    })
    .from(noteTagLinks)
    .innerJoin(noteTags, eq(noteTagLinks.tagId, noteTags.id))
    .where(inArray(noteTagLinks.noteId, noteIds))
    .all();

  const tagsByNote = new Map<string, Array<{ id: string; name: string; color: string }>>();
  for (const tl of tagLinks) {
    const arr = tagsByNote.get(tl.noteId) ?? [];
    arr.push({ id: tl.id, name: tl.name, color: tl.color });
    tagsByNote.set(tl.noteId, arr);
  }

  return rows.map((r) => ({
    id: r.id,
    folderId: r.folderId,
    title: r.title,
    snippet: r.snippet.replace(/\s+/g, " ").trim(),
    isPinned: Boolean(r.isPinned),
    isArchived: Boolean(r.isArchived),
    isTrashed: Boolean(r.isTrashed),
    sourceUrl: r.sourceUrl,
    shareToken: r.shareToken,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    tags: tagsByNote.get(r.id) ?? [],
  }));
}

export function maybeSnapshotRevision(note: NoteRow, force = false): void {
  const db = getDb();
  const now = Date.now();
  const latest = db
    .select()
    .from(noteRevisions)
    .where(eq(noteRevisions.noteId, note.id))
    .orderBy(desc(noteRevisions.createdAt))
    .limit(1)
    .get();

  if (
    !force &&
    latest &&
    now - latest.createdAt < REVISION_INTERVAL_MS &&
    Math.abs(latest.contentMd.length - note.contentMd.length) < 200
  ) {
    return;
  }

  if (latest && latest.title === note.title && latest.contentMd === note.contentMd) {
    return;
  }

  db.insert(noteRevisions)
    .values({
      id: newId("rev"),
      noteId: note.id,
      title: note.title,
      contentMd: note.contentMd,
      createdAt: now,
    })
    .run();

  // Prune older revisions beyond last 50
  const allRevs = db
    .select({ id: noteRevisions.id })
    .from(noteRevisions)
    .where(eq(noteRevisions.noteId, note.id))
    .orderBy(desc(noteRevisions.createdAt))
    .all();

  if (allRevs.length > MAX_REVISIONS_PER_NOTE) {
    const toDelete = allRevs.slice(MAX_REVISIONS_PER_NOTE).map((r) => r.id);
    db.delete(noteRevisions).where(inArray(noteRevisions.id, toDelete)).run();
  }
}

export function getBacklinksForNote(
  userId: string,
  noteTitle: string,
  excludeNoteId: string,
): Array<{ id: string; title: string; updatedAt: number }> {
  const target = noteTitle.trim().toLowerCase();
  if (!target) return [];

  const db = getDb();
  const candidates = db
    .select({
      id: notes.id,
      title: notes.title,
      contentMd: notes.contentMd,
      updatedAt: notes.updatedAt,
    })
    .from(notes)
    .where(and(eq(notes.userId, userId), eq(notes.isTrashed, false), ne(notes.id, excludeNoteId)))
    .all();

  const needle = `[[${target}`;
  return candidates
    .filter((c) => {
      const lower = c.contentMd.toLowerCase();
      return lower.includes(`${needle}]]`) || lower.includes(`${needle}|`);
    })
    .map(({ id, title, updatedAt }) => ({ id, title, updatedAt }));
}

function sanitizeFilename(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim().slice(0, 100) || "Untitled";
}

export async function exportNotesZip(userId: string): Promise<Buffer> {
  const db = getDb();
  const userFolders = db.select().from(noteFolders).where(eq(noteFolders.userId, userId)).all();
  const folderMap = new Map(userFolders.map((f) => [f.id, f]));

  const resolveFolderPath = (folderId: string | null): string => {
    const parts: string[] = [];
    let cur = folderId;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const f = folderMap.get(cur);
      if (!f) break;
      parts.unshift(sanitizeFilename(f.name));
      cur = f.parentId;
    }
    return parts.join("/");
  };

  const userNotes = db
    .select()
    .from(notes)
    .where(and(eq(notes.userId, userId), eq(notes.isTrashed, false)))
    .all();

  const tagLinks = db
    .select({ noteId: noteTagLinks.noteId, name: noteTags.name })
    .from(noteTagLinks)
    .innerJoin(noteTags, eq(noteTagLinks.tagId, noteTags.id))
    .where(eq(noteTags.userId, userId))
    .all();

  const tagsByNote = new Map<string, string[]>();
  for (const tl of tagLinks) {
    const arr = tagsByNote.get(tl.noteId) ?? [];
    arr.push(tl.name);
    tagsByNote.set(tl.noteId, arr);
  }

  const zip = new JSZip();
  const usedPaths = new Set<string>();

  for (const n of userNotes) {
    const dir = resolveFolderPath(n.folderId);
    const base = sanitizeFilename(n.title);
    let filePath = dir ? `${dir}/${base}.md` : `${base}.md`;
    let suffix = 2;
    while (usedPaths.has(filePath)) {
      filePath = dir ? `${dir}/${base}-${suffix}.md` : `${base}-${suffix}.md`;
      suffix += 1;
    }
    usedPaths.add(filePath);

    const nTags = tagsByNote.get(n.id) ?? [];
    const frontmatter = [
      "---",
      `title: ${JSON.stringify(n.title)}`,
      `created_at: ${new Date(n.createdAt).toISOString()}`,
      ...(nTags.length ? [`tags: [${nTags.map((t) => JSON.stringify(t)).join(", ")}]`] : []),
      ...(n.sourceUrl ? [`source_url: ${JSON.stringify(n.sourceUrl)}`] : []),
      "---",
      "",
      n.contentMd,
    ].join("\n");

    zip.file(filePath, frontmatter);
  }

  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

export async function importNotesFromFile(
  userId: string,
  filename: string,
  buffer: Buffer,
): Promise<{ imported: number }> {
  const db = getDb();
  const now = Date.now();
  let imported = 0;

  if (filename.toLowerCase().endsWith(".zip")) {
    const zip = await JSZip.loadAsync(buffer);
    const folderIdByPath = new Map<string, string>();

    const ensureFolder = (folderPath: string): string | null => {
      if (!folderPath) return null;
      const existingId = folderIdByPath.get(folderPath);
      if (existingId) return existingId;

      const parts = folderPath.split("/").filter(Boolean);
      let parentId: string | null = null;
      let acc = "";
      for (const part of parts) {
        acc = acc ? `${acc}/${part}` : part;
        let id = folderIdByPath.get(acc);
        if (!id) {
          id = newId("nfld");
          db.insert(noteFolders)
            .values({
              id,
              userId,
              parentId,
              name: part.slice(0, 80),
              icon: "folder",
              sortOrder: 0,
              createdAt: now,
            })
            .run();
          folderIdByPath.set(acc, id);
        }
        parentId = id;
      }
      return parentId;
    };

    const MAX_ZIP_NOTES = 500;
    const MAX_ZIP_BYTES = 50 * 1024 * 1024;
    let totalBytes = 0;

    for (const [entryPath, entry] of Object.entries(zip.files)) {
      if (imported >= MAX_ZIP_NOTES) break;
      if (entry.dir || !entryPath.toLowerCase().endsWith(".md")) continue;
      if (entryPath.includes("__MACOSX") || entryPath.startsWith(".")) continue;
      const content = await entry.async("string");
      totalBytes += Buffer.byteLength(content, "utf8");
      if (totalBytes > MAX_ZIP_BYTES) {
        throw new Error("Notes archive exceeds 50 MB decompressed size limit");
      }
      const slashIdx = entryPath.lastIndexOf("/");
      const dirPath = slashIdx > 0 ? entryPath.slice(0, slashIdx) : "";
      const baseName = (slashIdx >= 0 ? entryPath.slice(slashIdx + 1) : entryPath).replace(
        /\.md$/i,
        "",
      );
      const folderId = ensureFolder(dirPath);

      db.insert(notes)
        .values({
          id: newId("nte"),
          userId,
          folderId,
          title: baseName.slice(0, 200) || "Imported Note",
          contentMd: content.slice(0, 500_000),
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
      imported += 1;
    }
  } else {
    const title = filename.replace(/\.md$/i, "").slice(0, 200) || "Imported Note";
    const content = buffer.toString("utf8").slice(0, 500_000);
    db.insert(notes)
      .values({
        id: newId("nte"),
        userId,
        folderId: null,
        title,
        contentMd: content,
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
    imported = 1;
  }

  return { imported };
}
