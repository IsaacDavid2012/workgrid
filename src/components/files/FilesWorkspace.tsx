"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Download,
  File as FileIcon,
  Folder,
  FolderPlus,
  HardDrive,
  Lock,
  Paperclip,
  Share2,
  Trash2,
  Upload,
} from "lucide-react";

interface DriveItem {
  id: string;
  parentId: string | null;
  kind: "file" | "folder";
  name: string;
  contentType: string;
  sizeBytes: number;
  shareToken: string | null;
  hasSharePassword: boolean;
  trashedAt: number | null;
  updatedAt: number;
}

interface EmailAttItem {
  attachmentId: string;
  messageId: string;
  filename: string;
  sizeBytes: number;
  subject: string;
  fromAddr: string;
  createdAt: number;
}

interface MountedItem {
  name: string;
  relativePath: string;
  kind: "file" | "folder";
  sizeBytes: number;
  modifiedAt: number;
}

type Tab = "drive" | "attachments" | "mounted" | "trash";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function FilesWorkspace() {
  const [tab, setTab] = useState<Tab>("drive");
  const [parentId, setParentId] = useState<string | null>(null);
  const [items, setItems] = useState<DriveItem[]>([]);
  const [attachments, setAttachments] = useState<EmailAttItem[]>([]);
  const [mounted, setMounted] = useState<{
    enabled: boolean;
    mode: string;
    currentPath: string;
    items: MountedItem[];
  }>({ enabled: false, mode: "ro", currentPath: "", items: [] });
  const [usage, setUsage] = useState({ usedBytes: 0, quotaBytes: 1 });
  const [newFolderName, setNewFolderName] = useState("");
  const [uploading, setUploading] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [shareTarget, setShareTarget] = useState<DriveItem | null>(null);
  const [sharePassword, setSharePassword] = useState("");
  const [shareDays, setShareDays] = useState("7");

  const loadDrive = useCallback(async () => {
    const params = new URLSearchParams();
    if (tab === "trash") params.set("trashed", "true");
    else if (tab === "attachments") params.set("view", "email-attachments");
    else if (parentId) params.set("parentId", parentId);

    const res = await fetch(`/api/v1/files?${params.toString()}`);
    if (!res.ok) return;
    const data = await res.json();
    if (data.usage) setUsage(data.usage);
    if (tab === "attachments") setAttachments(data.attachments || []);
    else setItems(data.items || []);
  }, [tab, parentId]);

  const loadMounted = useCallback(async (relPath = "") => {
    const res = await fetch(`/api/v1/files/mounted?path=${encodeURIComponent(relPath)}`);
    if (res.ok) setMounted(await res.json());
  }, []);

  useEffect(() => {
    if (tab === "mounted") void loadMounted("");
    else void loadDrive();
  }, [tab, loadDrive, loadMounted]);

  async function handleChunkedUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    setBanner(null);
    const CHUNK_SIZE = 1024 * 1024; // 1 MiB resumable chunks
    try {
      for (const file of Array.from(files)) {
        const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));
        const uploadId = `up_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

        for (let i = 0; i < totalChunks; i++) {
          const slice = file.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
          const fd = new FormData();
          fd.append("uploadId", uploadId);
          fd.append("chunkIndex", String(i));
          fd.append("totalChunks", String(totalChunks));
          fd.append("filename", file.name);
          fd.append("contentType", file.type || "application/octet-stream");
          if (parentId) fd.append("parentId", parentId);
          fd.append("chunk", slice, file.name);

          const res = await fetch("/api/v1/files/upload", { method: "POST", body: fd });
          if (!res.ok) {
            const d = await res.json();
            throw new Error(d?.error?.message || "Upload failed");
          }
        }
      }
      setBanner("Upload complete.");
      await loadDrive();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function handleCreateFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    const res = await fetch("/api/v1/files/folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newFolderName.trim(), parentId }),
    });
    if (res.ok) {
      setNewFolderName("");
      void loadDrive();
    }
  }

  async function handleDelete(id: string) {
    await fetch(`/api/v1/files?id=${id}${tab === "trash" ? "&permanent=true" : ""}`, {
      method: "DELETE",
    });
    void loadDrive();
  }

  async function handleCreateShare(e: React.FormEvent) {
    e.preventDefault();
    if (!shareTarget) return;
    const res = await fetch(`/api/v1/files/${shareTarget.id}/share`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: sharePassword.trim() || null,
        expiresInDays: shareDays ? Number(shareDays) : null,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setBanner(`Share link: ${data.shareUrl}`);
      setShareTarget(null);
      setSharePassword("");
      void loadDrive();
    }
  }

  const pct = Math.min(100, Math.round((usage.usedBytes / Math.max(1, usage.quotaBytes)) * 100));

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
        <div className="flex flex-wrap gap-1 text-xs">
          {(
            [
              { id: "drive", label: "My Files", icon: Folder },
              { id: "attachments", label: "Email Attachments", icon: Paperclip },
              { id: "mounted", label: "Server Files", icon: HardDrive },
              { id: "trash", label: "Trash", icon: Trash2 },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setParentId(null);
                }}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                  tab === t.id
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 text-xs">
          <div className="hidden items-center gap-2 sm:flex">
            <span className="text-[var(--fg-muted)]">
              {formatBytes(usage.usedBytes)} / {formatBytes(usage.quotaBytes)}
            </span>
            <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
              <div className="h-full bg-[var(--accent)]" style={{ width: `${pct}%` }} />
            </div>
          </div>

          {tab === "drive" && (
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 font-medium text-[var(--accent-fg)]">
              <Upload className="h-3.5 w-3.5" />
              {uploading ? "Uploading..." : "Upload"}
              <input
                type="file"
                multiple
                className="sr-only"
                onChange={(e) => void handleChunkedUpload(e.target.files)}
              />
            </label>
          )}
        </div>
      </div>

      {banner && (
        <div className="flex items-center justify-between rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-4 py-2.5 text-xs text-[var(--accent)]">
          <span className="truncate">{banner}</span>
          <button type="button" onClick={() => setBanner(null)} className="ml-2 font-bold">
            ×
          </button>
        </div>
      )}

      {tab === "drive" && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {parentId ? (
            <button
              type="button"
              onClick={() => setParentId(null)}
              className="text-xs text-[var(--accent)] hover:underline"
            >
              ← Root Folder
            </button>
          ) : (
            <span className="text-xs text-[var(--fg-muted)]">Root Folder</span>
          )}
          <form onSubmit={handleCreateFolder} className="flex gap-1.5">
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="New folder name"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs"
            />
            <button
              type="submit"
              className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs hover:bg-[var(--bg-elevated)]"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              New Folder
            </button>
          </form>
        </div>
      )}

      {/* Share Config Form */}
      {shareTarget && (
        <form
          onSubmit={handleCreateShare}
          className="flex flex-wrap items-end gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-xs"
        >
          <div className="min-w-44 flex-1">
            <div className="mb-1 font-semibold">Share &quot;{shareTarget.name}&quot;</div>
            <input
              type="password"
              value={sharePassword}
              onChange={(e) => setSharePassword(e.target.value)}
              placeholder="Optional Argon2id password (min 4 chars)"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5"
            />
          </div>
          <div>
            <div className="mb-1 text-[var(--fg-muted)]">Expires (days)</div>
            <input
              type="number"
              min={1}
              max={365}
              value={shareDays}
              onChange={(e) => setShareDays(e.target.value)}
              className="w-24 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-[var(--accent)] px-4 py-1.5 font-medium text-[var(--accent-fg)]"
          >
            Create Share Link
          </button>
          <button
            type="button"
            onClick={() => setShareTarget(null)}
            className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5"
          >
            Cancel
          </button>
        </form>
      )}

      {/* Content List */}
      <div className="divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        {tab === "attachments" ? (
          attachments.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--fg-muted)]">
              No email attachments yet.
            </div>
          ) : (
            attachments.map((att) => (
              <div key={att.attachmentId} className="flex items-center justify-between px-4 py-3 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-medium">{att.filename}</div>
                  <div className="truncate text-[var(--fg-muted)]">
                    {att.subject} · {att.fromAddr} · {formatBytes(att.sizeBytes)}
                  </div>
                </div>
                <a
                  href={`/api/v1/messages/${att.messageId}/attachments/${att.attachmentId}`}
                  className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 hover:bg-[var(--bg-elevated)]"
                >
                  Download
                </a>
              </div>
            ))
          )
        ) : tab === "mounted" ? (
          !mounted.enabled ? (
            <div className="p-8 text-center text-xs text-[var(--fg-muted)]">
              Host folder mount is not configured. Set <code className="font-mono">MOUNTED_DIR=/data/mounted</code> in Docker Compose to browse server files with zero double-upload.
            </div>
          ) : (
            <>
              {mounted.currentPath && (
                <div className="px-4 py-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      const parts = mounted.currentPath.split("/");
                      parts.pop();
                      void loadMounted(parts.join("/"));
                    }}
                    className="text-[var(--accent)] hover:underline"
                  >
                    ← Up ({mounted.currentPath})
                  </button>
                </div>
              )}
              {mounted.items.map((m) => (
                <div key={m.relativePath} className="flex items-center justify-between px-4 py-3 text-xs">
                  <button
                    type="button"
                    onClick={() => m.kind === "folder" && void loadMounted(m.relativePath)}
                    className="flex min-w-0 items-center gap-2 text-left"
                  >
                    {m.kind === "folder" ? (
                      <Folder className="h-4 w-4 text-[var(--accent)]" />
                    ) : (
                      <FileIcon className="h-4 w-4 text-[var(--fg-muted)]" />
                    )}
                    <span className="truncate font-medium">{m.name}</span>
                  </button>
                  <div className="flex items-center gap-2">
                    {m.kind === "file" && (
                      <>
                        <span className="text-[var(--fg-muted)]">{formatBytes(m.sizeBytes)}</span>
                        <a
                          href={`/api/v1/files/mounted?path=${encodeURIComponent(m.relativePath)}&download=1`}
                          className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 hover:bg-[var(--bg-elevated)]"
                        >
                          Download
                        </a>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </>
          )
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--fg-muted)]">
            {tab === "trash" ? "Trash is empty." : "No files or folders here yet."}
          </div>
        ) : (
          items.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-2 px-4 py-3 text-xs">
              <button
                type="button"
                onClick={() => item.kind === "folder" && setParentId(item.id)}
                className="flex min-w-0 items-center gap-2.5 text-left"
              >
                {item.kind === "folder" ? (
                  <Folder className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                ) : (
                  <FileIcon className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-medium">{item.name}</span>
                    {item.hasSharePassword && <Lock className="h-3 w-3 text-[var(--accent)]" />}
                  </div>
                  <div className="text-[11px] text-[var(--fg-muted)]">
                    {item.kind === "file" ? formatBytes(item.sizeBytes) : "Folder"} ·{" "}
                    {new Date(item.updatedAt).toLocaleDateString()}
                  </div>
                </div>
              </button>

              <div className="flex shrink-0 items-center gap-1">
                {item.kind === "file" && tab !== "trash" && (
                  <>
                    <a
                      href={`/api/v1/files/${item.id}/content`}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Preview / Download"
                      className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
                    >
                      <Download className="h-4 w-4" />
                    </a>
                    <button
                      type="button"
                      onClick={() => setShareTarget(item)}
                      title="Share link"
                      className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
                    >
                      <Share2 className="h-4 w-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void handleDelete(item.id)}
                  title={tab === "trash" ? "Delete permanently" : "Move to trash"}
                  className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
