"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Archive,
  ArrowLeft,
  Clock,
  FileEdit,
  Folder,
  Image as ImageIcon,
  Inbox,
  Mail,
  Paperclip,
  PenSquare,
  Plus,
  RefreshCw,
  Reply,
  Search,
  Send,
  Settings,
  ShieldAlert,
  Star,
  Trash2,
  Undo2,
} from "lucide-react";
import { ComposerDialog, type ComposerDefaults } from "./ComposerDialog";

interface MailboxItem {
  id: string;
  domainId: string;
  hostname: string;
  localPart: string;
  address: string;
  displayName: string;
}

interface FolderItem {
  id: string;
  name: string;
  color: string;
}

interface MessageSummary {
  id: string;
  mailboxId: string;
  direction: string;
  status: string;
  folderId: string | null;
  threadId: string;
  fromAddr: string;
  toAddr: string;
  subject: string;
  snippet: string;
  isRead: boolean;
  isStarred: boolean;
  spamVerdict: string;
  createdAt: number;
  attachmentCount: number;
}

interface ThreadMessage {
  id: string;
  fromAddr: string;
  toAddr: string;
  ccAddr: string;
  subject: string;
  textBody: string;
  sanitizedHtml: string;
  sandboxSrcDoc: string;
  hasRemoteImages: boolean;
  providerMessageId: string | null;
  references: string[];
  spamSignals: string[];
  createdAt: number;
  attachments: Array<{
    id: string;
    filename: string;
    contentType: string;
    sizeBytes: number;
  }>;
}

const SYSTEM_VIEWS = [
  { id: "received", label: "Inbox", icon: Inbox },
  { id: "sent", label: "Sent", icon: Send },
  { id: "scheduled", label: "Scheduled", icon: Clock },
  { id: "draft", label: "Drafts", icon: FileEdit },
  { id: "archived", label: "Archive", icon: Archive },
  { id: "spam", label: "Spam", icon: ShieldAlert },
  { id: "trash", label: "Trash", icon: Trash2 },
] as const;

export function MailWorkspace() {
  const [mailboxes, setMailboxes] = useState<MailboxItem[]>([]);
  const [activeMailboxId, setActiveMailboxId] = useState<string>("");
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [activeStatus, setActiveStatus] = useState<string>("received");
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [messages, setMessages] = useState<MessageSummary[]>([]);
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const [threadMessages, setThreadMessages] = useState<ThreadMessage[]>([]);
  const [allowRemoteImages, setAllowRemoteImages] = useState(false);
  const [loading, setLoading] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerDefaults, setComposerDefaults] = useState<ComposerDefaults | undefined>();
  const [undoBanner, setUndoBanner] = useState<{ messageId: string; expiresAt: number } | null>(
    null,
  );
  const [newFolderName, setNewFolderName] = useState("");
  const [addingFolder, setAddingFolder] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const touchStartX = useRef<number>(0);

  const activeMailbox = mailboxes.find((m) => m.id === activeMailboxId) ?? null;

  const loadMailboxes = useCallback(async () => {
    const res = await fetch("/api/v1/mailboxes");
    if (!res.ok) return;
    const data = await res.json();
    const list = (data.items || []) as MailboxItem[];
    setMailboxes(list);
    if (list.length > 0 && !activeMailboxId) {
      setActiveMailboxId(list[0]!.id);
    }
    setLoading(false);
  }, [activeMailboxId]);

  const loadFolders = useCallback(async (mbxId: string) => {
    if (!mbxId) return;
    const res = await fetch(`/api/v1/mailboxes/${mbxId}/folders`);
    if (res.ok) {
      const data = await res.json();
      setFolders(data.items || []);
    }
  }, []);

  const loadMessages = useCallback(async () => {
    if (!activeMailboxId) return;
    const params = new URLSearchParams({ mailboxId: activeMailboxId, limit: "50" });
    if (activeFolderId) params.set("folderId", activeFolderId);
    else if (activeStatus) params.set("status", activeStatus);
    if (searchQuery.trim()) params.set("q", searchQuery.trim());

    const res = await fetch(`/api/v1/messages?${params.toString()}`);
    if (res.ok) {
      const data = await res.json();
      setMessages(data.items || []);
    }
  }, [activeMailboxId, activeFolderId, activeStatus, searchQuery]);

  const loadThread = useCallback(
    async (threadId: string, remote = false) => {
      const res = await fetch(
        `/api/v1/threads/${threadId}${remote ? "?remoteImages=1" : ""}`,
      );
      if (res.ok) {
        const data = await res.json();
        setThreadMessages(data.items || []);
      }
    },
    [],
  );

  useEffect(() => {
    void loadMailboxes();
  }, [loadMailboxes]);

  useEffect(() => {
    if (activeMailboxId) {
      void loadFolders(activeMailboxId);
      void loadMessages();
    }
  }, [activeMailboxId, loadFolders, loadMessages]);

  // Listen to WebSocket live mail events
  useEffect(() => {
    if (!activeMailboxId) return;
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/api/ws`);
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as { type?: string };
        if (msg.type === "mail.received" || msg.type === "mail.sent") {
          void loadMessages();
        }
      } catch {
        // ignore non-json
      }
    };
    return () => ws.close();
  }, [activeMailboxId, loadMessages]);

  async function selectMessage(msg: MessageSummary) {
    setSelectedMsgId(msg.id);
    setAllowRemoteImages(false);
    await loadThread(msg.threadId, false);
    if (!msg.isRead) {
      await fetch(`/api/v1/messages/${msg.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isRead: true }),
      });
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, isRead: true } : m)));
    }
  }

  async function updateMessage(id: string, patch: Record<string, unknown>) {
    await fetch(`/api/v1/messages/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (patch.status && patch.status !== activeStatus) {
      setMessages((prev) => prev.filter((m) => m.id !== id));
      if (selectedMsgId === id) {
        setSelectedMsgId(null);
        setThreadMessages([]);
      }
    } else {
      setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
    }
  }

  async function handleUndoSend() {
    if (!undoBanner || !activeMailboxId) return;
    const res = await fetch("/api/v1/send", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mailboxId: activeMailboxId, messageId: undoBanner.messageId }),
    });
    if (res.ok) {
      setUndoBanner(null);
      void loadMessages();
    }
  }

  async function handleCreateFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!activeMailboxId || !newFolderName.trim()) return;
    const res = await fetch(`/api/v1/mailboxes/${activeMailboxId}/folders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newFolderName.trim() }),
    });
    if (res.ok) {
      setNewFolderName("");
      setAddingFolder(false);
      void loadFolders(activeMailboxId);
    }
  }

  // Keyboard shortcuts: j/k navigate, e archive, # trash, c compose, r reply, / search
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "c" && activeMailbox) {
        e.preventDefault();
        setComposerDefaults(undefined);
        setComposerOpen(true);
      } else if (e.key === "j" && messages.length > 0) {
        const idx = messages.findIndex((m) => m.id === selectedMsgId);
        const next = messages[Math.min(messages.length - 1, idx + 1)];
        if (next) void selectMessage(next);
      } else if (e.key === "k" && messages.length > 0) {
        const idx = messages.findIndex((m) => m.id === selectedMsgId);
        const prev = messages[Math.max(0, idx - 1)];
        if (prev) void selectMessage(prev);
      } else if (e.key === "e" && selectedMsgId) {
        void updateMessage(selectedMsgId, { status: "archived" });
      } else if (e.key === "#" && selectedMsgId) {
        void updateMessage(selectedMsgId, { status: "trash" });
      } else if (e.key === "r" && threadMessages.length > 0) {
        const last = threadMessages[threadMessages.length - 1]!;
        setComposerDefaults({
          to: last.fromAddr.replace(/^.*</, "").replace(/>.*$/, "").trim(),
          subject: last.subject.toLowerCase().startsWith("re:") ? last.subject : `Re: ${last.subject}`,
          inReplyTo: last.providerMessageId ?? undefined,
          references: last.references,
        });
        setComposerOpen(true);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  if (loading) {
    return <div className="p-8 text-sm text-[var(--fg-muted)]">Loading mail...</div>;
  }

  if (mailboxes.length === 0) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center">
        <Mail className="mx-auto h-10 w-10 text-[var(--accent)]" />
        <h1 className="mt-4 text-xl font-semibold">Set up your first Domain & Mailbox</h1>
        <p className="mt-2 text-sm text-[var(--fg-muted)]">
          Add a custom domain, inspect live MX/SPF/DKIM/DMARC DNS records, and create your first mailbox to start sending and receiving email.
        </p>
        <Link
          href="/mail/settings"
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
        >
          <Settings className="h-4 w-4" />
          Open Mail Settings
        </Link>
      </div>
    );
  }

  const selectedSummary = messages.find((m) => m.id === selectedMsgId) ?? null;

  return (
    <div className="flex h-[calc(100dvh-7.5rem)] flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:h-[calc(100dvh-6rem)] lg:flex-row">
      {/* Left Folder Sidebar */}
      <aside className="hidden w-56 shrink-0 flex-col border-r border-[var(--border-subtle)] p-3 lg:flex">
        <select
          value={activeMailboxId}
          onChange={(e) => {
            setActiveMailboxId(e.target.value);
            setSelectedMsgId(null);
            setThreadMessages([]);
          }}
          className="mb-3 w-full truncate rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium"
        >
          {mailboxes.map((m) => (
            <option key={m.id} value={m.id}>
              {m.address}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => {
            setComposerDefaults(undefined);
            setComposerOpen(true);
          }}
          className="mb-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-3 py-2 text-sm font-medium text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)]"
        >
          <PenSquare className="h-4 w-4" />
          Compose
        </button>

        <nav className="space-y-0.5">
          {SYSTEM_VIEWS.map((v) => {
            const Icon = v.icon;
            const active = !activeFolderId && activeStatus === v.id;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => {
                  setActiveFolderId(null);
                  setActiveStatus(v.id);
                  setSelectedMsgId(null);
                  setThreadMessages([]);
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                  active
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)]"
                }`}
              >
                <Icon className="h-4 w-4" />
                {v.label}
              </button>
            );
          })}
        </nav>

        <div className="mt-5 flex items-center justify-between px-2.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]">
            Folders
          </span>
          <button
            type="button"
            onClick={() => setAddingFolder((p) => !p)}
            className="rounded p-0.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
            title="New folder"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        {addingFolder && (
          <form onSubmit={handleCreateFolder} className="mt-1.5 flex gap-1 px-1">
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Folder name"
              className="min-w-0 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-xs"
            />
            <button
              type="submit"
              className="rounded bg-[var(--accent)] px-2 py-1 text-xs text-[var(--accent-fg)]"
            >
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
                setActiveFolderId(f.id);
                setSelectedMsgId(null);
                setThreadMessages([]);
              }}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                activeFolderId === f.id
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
              }`}
            >
              <Folder className="h-3.5 w-3.5" style={{ color: f.color }} />
              <span className="truncate">{f.name}</span>
            </button>
          ))}
        </div>

        <Link
          href="/mail/settings"
          className="mt-2 flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-xs font-medium text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)]"
        >
          <Settings className="h-3.5 w-3.5" />
          Domains, Rules & Aliases
        </Link>
      </aside>

      {/* Message List Pane */}
      <section
        className={`flex flex-col border-r border-[var(--border-subtle)] lg:w-80 xl:w-96 ${
          selectedMsgId ? "hidden lg:flex" : "flex flex-1 lg:flex-none"
        }`}
      >
        <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] p-2.5">
          <div className="flex flex-1 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="from: is:unread has:attachment..."
              className="w-full bg-transparent text-xs focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => void loadMessages()}
            title="Refresh"
            className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
          <Link
            href="/mail/settings"
            title="Mail Settings"
            className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)] lg:hidden"
          >
            <Settings className="h-4 w-4" />
          </Link>
        </div>

        <div className="flex-1 divide-y divide-[var(--border-subtle)] overflow-y-auto">
          {messages.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--fg-muted)]">
              No messages in this view.
            </div>
          ) : (
            messages.map((m) => {
              const selected = m.id === selectedMsgId;
              return (
                <div
                  key={m.id}
                  onClick={() => void selectMessage(m)}
                  onTouchStart={(e) => {
                    touchStartX.current = e.touches[0]?.clientX ?? 0;
                  }}
                  onTouchEnd={(e) => {
                    const endX = e.changedTouches[0]?.clientX ?? 0;
                    const dx = endX - touchStartX.current;
                    if (dx > 90) void updateMessage(m.id, { status: "archived" });
                    else if (dx < -90) void updateMessage(m.id, { status: "trash" });
                  }}
                  className={`cursor-pointer px-3.5 py-3 transition ${
                    selected
                      ? "bg-[var(--accent-soft)]"
                      : "hover:bg-[var(--bg-elevated)]/60"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`truncate text-xs ${
                        m.isRead ? "text-[var(--fg-muted)]" : "font-semibold text-[var(--fg-primary)]"
                      }`}
                    >
                      {m.direction === "outbound" ? `To: ${m.toAddr}` : m.fromAddr}
                    </span>
                    <span className="shrink-0 text-[10px] text-[var(--fg-muted)]">
                      {new Date(m.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <span
                      className={`truncate text-sm ${
                        m.isRead ? "font-normal" : "font-semibold"
                      }`}
                    >
                      {m.subject || "(no subject)"}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      {m.attachmentCount > 0 && (
                        <Paperclip className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void updateMessage(m.id, { isStarred: !m.isStarred });
                        }}
                        className="p-0.5"
                      >
                        <Star
                          className={`h-3.5 w-3.5 ${
                            m.isStarred
                              ? "fill-amber-400 text-amber-400"
                              : "text-[var(--fg-muted)]"
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-xs text-[var(--fg-muted)]">{m.snippet}</p>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Thread Detail Pane */}
      <section
        className={`flex min-w-0 flex-1 flex-col ${
          selectedMsgId ? "flex" : "hidden lg:flex"
        }`}
      >
        {threadMessages.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-sm text-[var(--fg-muted)]">
            <Mail className="mb-3 h-8 w-8 opacity-40" />
            Select a conversation to read
            <p className="mt-2 text-xs opacity-75">
              Shortcuts: <kbd>j</kbd>/<kbd>k</kbd> navigate · <kbd>e</kbd> archive · <kbd>r</kbd> reply · <kbd>c</kbd> compose
            </p>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMsgId(null);
                    setThreadMessages([]);
                  }}
                  className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)] lg:hidden"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <h2 className="truncate text-sm font-semibold">
                  {threadMessages[0]!.subject || "(no subject)"}
                </h2>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {selectedSummary && (
                  <>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await fetch(`/api/v1/messages/${selectedSummary.id}/save-to-note`, {
                          method: "POST",
                        });
                        if (res.ok) {
                          const d = await res.json();
                          window.location.href = `/notes?id=${d.noteId}`;
                        }
                      }}
                      title="Save email to Notes"
                      className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
                    >
                      <FileEdit className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void updateMessage(selectedSummary.id, { status: "archived" })}
                      title="Archive (e)"
                      className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
                    >
                      <Archive className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void updateMessage(selectedSummary.id, { status: "trash" })}
                      title="Delete (#)"
                      className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const last = threadMessages[threadMessages.length - 1]!;
                    setComposerDefaults({
                      to: last.fromAddr.replace(/^.*</, "").replace(/>.*$/, "").trim(),
                      subject: last.subject.toLowerCase().startsWith("re:")
                        ? last.subject
                        : `Re: ${last.subject}`,
                      inReplyTo: last.providerMessageId ?? undefined,
                      references: last.references,
                    });
                    setComposerOpen(true);
                  }}
                  className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)]"
                >
                  <Reply className="h-3.5 w-3.5" />
                  Reply
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              {threadMessages.map((msg) => (
                <article
                  key={msg.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{msg.fromAddr}</div>
                      <div className="text-xs text-[var(--fg-muted)]">To: {msg.toAddr}</div>
                      {msg.ccAddr && (
                        <div className="text-xs text-[var(--fg-muted)]">CC: {msg.ccAddr}</div>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className="text-xs text-[var(--fg-muted)]">
                        {new Date(msg.createdAt).toLocaleString()}
                      </span>
                      {msg.spamSignals.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {msg.spamSignals.slice(0, 3).map((sig) => (
                            <span
                              key={sig}
                              className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-muted)]"
                            >
                              {sig}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {msg.hasRemoteImages && !allowRemoteImages && (
                    <div className="mt-3 flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
                      <span className="flex items-center gap-1.5 text-[var(--fg-muted)]">
                        <ImageIcon className="h-3.5 w-3.5" />
                        Remote images are blocked to protect your privacy.
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setAllowRemoteImages(true);
                          if (selectedSummary) void loadThread(selectedSummary.threadId, true);
                        }}
                        className="font-medium text-[var(--accent)] hover:underline"
                      >
                        Load remote images
                      </button>
                    </div>
                  )}

                  <div className="mt-3">
                    {msg.sandboxSrcDoc ? (
                      <iframe
                        title={`Email ${msg.id}`}
                        sandbox="allow-popups allow-popups-to-escape-sandbox"
                        srcDoc={msg.sandboxSrcDoc}
                        className="min-h-64 w-full rounded-lg border border-[var(--border-subtle)] bg-white"
                      />
                    ) : (
                      <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed">
                        {msg.textBody}
                      </pre>
                    )}
                  </div>

                  {msg.attachments.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--border-subtle)] pt-3">
                      {msg.attachments.map((att) => (
                        <a
                          key={att.id}
                          href={`/api/v1/messages/${msg.id}/attachments/${att.id}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs hover:border-[var(--border-strong)]"
                        >
                          <Paperclip className="h-3.5 w-3.5 text-[var(--accent)]" />
                          {att.filename} ({Math.ceil(att.sizeBytes / 1024)} KB)
                        </a>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          </>
        )}
      </section>

      {/* Mobile Floating Compose Button */}
      <button
        type="button"
        onClick={() => {
          setComposerDefaults(undefined);
          setComposerOpen(true);
        }}
        aria-label="Compose email"
        className="fixed bottom-20 right-4 z-30 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-lg lg:hidden"
      >
        <PenSquare className="h-5 w-5" />
      </button>

      {/* Undo-Send Toast */}
      {undoBanner && (
        <div className="fixed bottom-20 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs shadow-xl lg:bottom-6">
          <span>Message queued for delivery.</span>
          <button
            type="button"
            onClick={() => void handleUndoSend()}
            className="flex items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1 font-medium text-[var(--accent-fg)]"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Undo Send
          </button>
        </div>
      )}

      {activeMailbox && (
        <ComposerDialog
          open={composerOpen}
          mailboxId={activeMailbox.id}
          fromAddress={activeMailbox.address}
          defaults={composerDefaults}
          onClose={() => setComposerOpen(false)}
          onQueued={(info) => {
            if (info.undoDelaySec > 0) {
              setUndoBanner({
                messageId: info.messageId,
                expiresAt: info.scheduledAt,
              });
              setTimeout(() => setUndoBanner(null), info.undoDelaySec * 1000);
            }
            void loadMessages();
          }}
        />
      )}
    </div>
  );
}
