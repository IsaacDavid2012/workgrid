"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Archive,
  Download,
  Eye,
  FileText,
  Folder,
  History,
  Link2,
  Paperclip,
  PenLine,
  Pin,
  Plus,
  Search,
  Share2,
  Trash2,
  Upload,
} from "lucide-react";

interface FolderItem {
  id: string;
  parentId: string | null;
  name: string;
}

interface NoteListItem {
  id: string;
  folderId: string | null;
  title: string;
  snippet: string;
  isPinned: boolean;
  isArchived: boolean;
  isTrashed: boolean;
  shareToken: string | null;
  updatedAt: number;
  tags: Array<{ id: string; name: string; color: string }>;
}

interface NoteDetail {
  id: string;
  folderId: string | null;
  title: string;
  contentMd: string;
  renderedHtml: string;
  isPinned: boolean;
  isArchived: boolean;
  isTrashed: boolean;
  sourceUrl: string | null;
  shareToken: string | null;
  updatedAt: number;
  tags: Array<{ id: string; name: string; color: string }>;
  attachments: Array<{ id: string; filename: string; sizeBytes: number }>;
  backlinks: Array<{ id: string; title: string; updatedAt: number }>;
}

interface RevisionItem {
  id: string;
  title: string;
  contentMd: string;
  createdAt: number;
}

// Lightweight IndexedDB draft cache for offline recovery
function saveOfflineDraft(noteId: string, title: string, contentMd: string) {
  try {
    const req = indexedDB.open("workgrid_note_drafts", 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains("drafts")) {
        req.result.createObjectStore("drafts", { keyPath: "noteId" });
      }
    };
    req.onsuccess = () => {
      const tx = req.result.transaction("drafts", "readwrite");
      tx.objectStore("drafts").put({ noteId, title, contentMd, savedAt: Date.now() });
    };
  } catch {
    // ignore if IndexedDB unavailable
  }
}

export function NotesWorkspace({ initialNoteId }: { initialNoteId?: string }) {
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [showTrash, setShowTrash] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [notesList, setNotesList] = useState<NoteListItem[]>([]);
  const [activeNote, setActiveNote] = useState<NoteDetail | null>(null);
  const [title, setTitle] = useState("");
  const [contentMd, setContentMd] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [previewMode, setPreviewMode] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "dirty">("saved");
  const [revisions, setRevisions] = useState<RevisionItem[] | null>(null);
  const [newFolderName, setNewFolderName] = useState("");
  const [addingFolder, setAddingFolder] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadFolders = useCallback(async () => {
    const res = await fetch("/api/v1/note-folders");
    if (res.ok) setFolders((await res.json()).items || []);
  }, []);

  const loadNotes = useCallback(async () => {
    const params = new URLSearchParams();
    if (activeFolderId) params.set("folderId", activeFolderId);
    if (showTrash) params.set("trashed", "true");
    if (searchQuery.trim()) params.set("q", searchQuery.trim());
    const res = await fetch(`/api/v1/notes?${params.toString()}`);
    if (res.ok) setNotesList((await res.json()).items || []);
  }, [activeFolderId, showTrash, searchQuery]);

  const openNote = useCallback(async (id: string) => {
    const res = await fetch(`/api/v1/notes/${id}`);
    if (!res.ok) return;
    const { note } = (await res.json()) as { note: NoteDetail };
    setActiveNote(note);
    setTitle(note.title);
    setContentMd(note.contentMd);
    setTagsInput(note.tags.map((t) => t.name).join(", "));
    setRevisions(null);
    setSaveState("saved");
  }, []);

  useEffect(() => {
    void loadFolders();
  }, [loadFolders]);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes]);

  useEffect(() => {
    if (initialNoteId) void openNote(initialNoteId);
  }, [initialNoteId, openNote]);

  // 500ms debounced autosave + IndexedDB offline draft cache
  const scheduleAutosave = useCallback(
    (noteId: string, nextTitle: string, nextContent: string, nextTagsStr: string) => {
      setSaveState("dirty");
      saveOfflineDraft(noteId, nextTitle, nextContent);
      if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
      autosaveTimer.current = setTimeout(async () => {
        setSaveState("saving");
        const tags = nextTagsStr
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean);
        const res = await fetch(`/api/v1/notes/${noteId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: nextTitle, contentMd: nextContent, tags }),
        });
        if (res.ok) {
          setSaveState("saved");
          void loadNotes();
        }
      }, 500);
    },
    [loadNotes],
  );

  async function handleCreateNote() {
    const res = await fetch("/api/v1/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Untitled Note",
        contentMd: "",
        folderId: activeFolderId,
      }),
    });
    if (res.ok) {
      const { note } = await res.json();
      await loadNotes();
      await openNote(note.id);
    }
  }

  async function handleCreateFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    const res = await fetch("/api/v1/note-folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newFolderName.trim() }),
    });
    if (res.ok) {
      setNewFolderName("");
      setAddingFolder(false);
      void loadFolders();
    }
  }

  async function handleTogglePin() {
    if (!activeNote) return;
    await fetch(`/api/v1/notes/${activeNote.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isPinned: !activeNote.isPinned }),
    });
    setActiveNote({ ...activeNote, isPinned: !activeNote.isPinned });
    void loadNotes();
  }

  async function handleTrashNote() {
    if (!activeNote) return;
    await fetch(`/api/v1/notes/${activeNote.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isTrashed: !activeNote.isTrashed }),
    });
    setActiveNote(null);
    void loadNotes();
  }

  async function handleShare() {
    if (!activeNote) return;
    const res = await fetch(`/api/v1/notes/${activeNote.id}/share`, { method: "POST" });
    if (res.ok) {
      const data = await res.json();
      setActiveNote({ ...activeNote, shareToken: data.shareToken });
      setBanner(`Public share link: ${data.shareUrl}`);
      try {
        await navigator.clipboard.writeText(data.shareUrl);
      } catch {
        // ignore clipboard failure on http
      }
    }
  }

  async function handleUploadAttachment(file: File | null) {
    if (!file || !activeNote) return;
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch(`/api/v1/notes/${activeNote.id}/attachments`, {
      method: "POST",
      body: fd,
    });
    if (res.ok) {
      const { attachment } = await res.json();
      const mdLink = file.type.startsWith("image/")
        ? `\n![${attachment.filename}](${attachment.url})\n`
        : `\n[${attachment.filename}](${attachment.url})\n`;
      const nextContent = contentMd + mdLink;
      setContentMd(nextContent);
      scheduleAutosave(activeNote.id, title, nextContent, tagsInput);
      void openNote(activeNote.id);
    }
  }

  async function handleLoadRevisions() {
    if (!activeNote) return;
    const res = await fetch(`/api/v1/notes/${activeNote.id}/revisions`);
    if (res.ok) setRevisions((await res.json()).items || []);
  }

  async function handleRestoreRevision(revisionId: string) {
    if (!activeNote) return;
    const res = await fetch(`/api/v1/notes/${activeNote.id}/revisions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revisionId }),
    });
    if (res.ok) {
      await openNote(activeNote.id);
      setBanner("Revision restored.");
    }
  }

  async function handleImport(file: File | null) {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/v1/notes/export", { method: "POST", body: fd });
    if (res.ok) {
      const d = await res.json();
      setBanner(`Imported ${d.imported} note(s).`);
      void loadFolders();
      void loadNotes();
    }
  }

  return (
    <div className="flex h-[calc(100dvh-7.5rem)] flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:h-[calc(100dvh-6rem)] lg:flex-row">
      {/* Left Folders Sidebar */}
      <aside className="hidden w-52 shrink-0 flex-col border-r border-[var(--border-subtle)] p-3 lg:flex">
        <button
          type="button"
          onClick={() => void handleCreateNote()}
          className="mb-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 py-2 text-xs font-medium text-[var(--accent-fg)]"
        >
          <Plus className="h-4 w-4" />
          New Note
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveFolderId(null);
            setShowTrash(false);
          }}
          className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium ${
            !activeFolderId && !showTrash
              ? "bg-[var(--accent-soft)] text-[var(--accent)]"
              : "text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
          }`}
        >
          <FileText className="h-4 w-4" />
          All Notes
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveFolderId(null);
            setShowTrash(true);
          }}
          className={`mt-0.5 flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium ${
            showTrash
              ? "bg-[var(--accent-soft)] text-[var(--accent)]"
              : "text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
          }`}
        >
          <Trash2 className="h-4 w-4" />
          Trash
        </button>

        <div className="mt-4 flex items-center justify-between px-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]">
            Folders
          </span>
          <button
            type="button"
            onClick={() => setAddingFolder((p) => !p)}
            className="rounded p-0.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        {addingFolder && (
          <form onSubmit={handleCreateFolder} className="mt-1.5 flex gap-1">
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Folder"
              className="min-w-0 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-xs"
            />
            <button type="submit" className="rounded bg-[var(--accent)] px-2 text-xs text-[var(--accent-fg)]">
              Add
            </button>
          </form>
        )}

        <div className="mt-1 flex-1 space-y-0.5 overflow-y-auto">
          {folders.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setShowTrash(false);
                setActiveFolderId(f.id);
              }}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs ${
                activeFolderId === f.id
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
              }`}
            >
              <Folder className="h-3.5 w-3.5" />
              <span className="truncate">{f.name}</span>
            </button>
          ))}
        </div>

        <div className="mt-2 flex gap-1.5 border-t border-[var(--border-subtle)] pt-2">
          <label className="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] py-1.5 text-[11px] hover:bg-[var(--bg-elevated)]">
            <Upload className="h-3 w-3" />
            Import
            <input
              type="file"
              accept=".md,.zip"
              className="sr-only"
              onChange={(e) => void handleImport(e.target.files?.[0] ?? null)}
            />
          </label>
          <a
            href="/api/v1/notes/export?format=zip"
            className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] py-1.5 text-[11px] hover:bg-[var(--bg-elevated)]"
          >
            <Download className="h-3 w-3" />
            Export
          </a>
        </div>
      </aside>

      {/* Notes List */}
      <section
        className={`flex flex-col border-r border-[var(--border-subtle)] lg:w-72 ${
          activeNote ? "hidden lg:flex" : "flex flex-1 lg:flex-none"
        }`}
      >
        <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] p-2.5">
          <div className="flex flex-1 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search notes (FTS5)..."
              className="w-full bg-transparent text-xs focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => void handleCreateNote()}
            className="rounded-lg bg-[var(--accent)] p-1.5 text-[var(--accent-fg)] lg:hidden"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 divide-y divide-[var(--border-subtle)] overflow-y-auto">
          {notesList.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--fg-muted)]">No notes yet.</div>
          ) : (
            notesList.map((n) => (
              <div
                key={n.id}
                onClick={() => void openNote(n.id)}
                className={`cursor-pointer px-3.5 py-3 transition ${
                  activeNote?.id === n.id
                    ? "bg-[var(--accent-soft)]"
                    : "hover:bg-[var(--bg-elevated)]/60"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-sm font-medium">{n.title}</span>
                  {n.isPinned && <Pin className="h-3 w-3 shrink-0 text-[var(--accent)]" />}
                </div>
                <p className="mt-0.5 line-clamp-2 text-xs text-[var(--fg-muted)]">
                  {n.snippet || "Empty note"}
                </p>
                {n.tags.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {n.tags.map((t) => (
                      <span
                        key={t.id}
                        className="rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] text-[var(--fg-muted)]"
                      >
                        #{t.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      {/* Editor / Preview Pane */}
      <section className={`flex min-w-0 flex-1 flex-col ${activeNote ? "flex" : "hidden lg:flex"}`}>
        {!activeNote ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-sm text-[var(--fg-muted)]">
            <FileText className="mb-2 h-8 w-8 opacity-40" />
            Select a note or create a new Markdown note
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-2">
              <div className="flex items-center gap-2 text-xs text-[var(--fg-muted)]">
                <button
                  type="button"
                  onClick={() => setActiveNote(null)}
                  className="rounded px-2 py-1 hover:bg-[var(--bg-elevated)] lg:hidden"
                >
                  ← Notes
                </button>
                <span>
                  {saveState === "saving"
                    ? "Saving..."
                    : saveState === "dirty"
                      ? "Unsaved"
                      : "Saved"}
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={async () => {
                    if (!previewMode) await openNote(activeNote.id);
                    setPreviewMode((p) => !p);
                  }}
                  title="Toggle Preview"
                  className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-xs hover:bg-[var(--bg-elevated)]"
                >
                  {previewMode ? <PenLine className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {previewMode ? "Edit" : "Preview"}
                </button>
                <label
                  title="Attach file/image"
                  className="cursor-pointer rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
                >
                  <Paperclip className="h-4 w-4" />
                  <input
                    type="file"
                    className="sr-only"
                    onChange={(e) => void handleUploadAttachment(e.target.files?.[0] ?? null)}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void handleTogglePin()}
                  title="Pin note"
                  className={`rounded-lg p-1.5 ${
                    activeNote.isPinned ? "text-[var(--accent)]" : "text-[var(--fg-muted)]"
                  } hover:bg-[var(--bg-elevated)]`}
                >
                  <Pin className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleLoadRevisions()}
                  title="Revision history"
                  className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
                >
                  <History className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleShare()}
                  title="Create public share link"
                  className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
                >
                  <Share2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleTrashNote()}
                  title="Move to trash"
                  className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                >
                  <Archive className="h-4 w-4" />
                </button>
              </div>
            </div>

            {banner && (
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--accent-soft)] px-4 py-2 text-xs text-[var(--accent)]">
                <span className="truncate">{banner}</span>
                <button type="button" onClick={() => setBanner(null)} className="ml-2 font-bold">
                  ×
                </button>
              </div>
            )}

            <div className="flex flex-1 flex-col overflow-y-auto p-5">
              <input
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  scheduleAutosave(activeNote.id, e.target.value, contentMd, tagsInput);
                }}
                placeholder="Note title"
                className="w-full bg-transparent text-2xl font-semibold tracking-tight focus:outline-none"
              />

              <input
                type="text"
                value={tagsInput}
                onChange={(e) => {
                  setTagsInput(e.target.value);
                  scheduleAutosave(activeNote.id, title, contentMd, e.target.value);
                }}
                placeholder="Tags (comma-separated, e.g. project, reading)"
                className="mt-2 w-full bg-transparent text-xs text-[var(--fg-muted)] focus:outline-none"
              />

              {previewMode ? (
                <div
                  className="prose prose-sm mt-4 max-w-none flex-1 leading-relaxed"
                  dangerouslySetInnerHTML={{ __html: activeNote.renderedHtml }}
                />
              ) : (
                <textarea
                  value={contentMd}
                  onChange={(e) => {
                    setContentMd(e.target.value);
                    scheduleAutosave(activeNote.id, title, e.target.value, tagsInput);
                  }}
                  placeholder="Write Markdown... Use - [ ] for checklists and [[Note Title]] for wiki-links."
                  className="mt-4 min-h-72 w-full flex-1 resize-none bg-transparent font-mono text-sm leading-relaxed focus:outline-none"
                />
              )}

              {/* Backlinks Panel */}
              {activeNote.backlinks.length > 0 && (
                <div className="mt-6 border-t border-[var(--border-subtle)] pt-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fg-muted)]">
                    <Link2 className="h-3.5 w-3.5" />
                    Linked Mentions ({activeNote.backlinks.length})
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {activeNote.backlinks.map((bl) => (
                      <button
                        key={bl.id}
                        type="button"
                        onClick={() => void openNote(bl.id)}
                        className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-xs hover:border-[var(--accent)]"
                      >
                        [[{bl.title}]]
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Revisions Drawer */}
              {revisions && (
                <div className="mt-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs">
                  <div className="mb-2 flex items-center justify-between font-semibold">
                    <span>Revision History ({revisions.length})</span>
                    <button type="button" onClick={() => setRevisions(null)}>
                      Close
                    </button>
                  </div>
                  {revisions.length === 0 ? (
                    <p className="text-[var(--fg-muted)]">No previous revisions yet.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {revisions.slice(0, 10).map((rev) => (
                        <li key={rev.id} className="flex items-center justify-between">
                          <span>
                            {new Date(rev.createdAt).toLocaleString()} — {rev.title}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleRestoreRevision(rev.id)}
                            className="text-[var(--accent)] hover:underline"
                          >
                            Restore
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
