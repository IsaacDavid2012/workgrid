"use client";

import { useEffect, useRef, useState } from "react";
import { Paperclip, Send, X } from "lucide-react";

export interface ComposerDefaults {
  to?: string;
  subject?: string;
  inReplyTo?: string;
  references?: string[];
}

interface PendingAttachment {
  filename: string;
  contentType: string;
  contentBase64: string;
  sizeBytes: number;
}

export function ComposerDialog({
  open,
  mailboxId,
  fromAddress,
  defaults,
  onClose,
  onQueued,
}: {
  open: boolean;
  mailboxId: string;
  fromAddress: string;
  defaults?: ComposerDefaults;
  onClose: () => void;
  onQueued: (info: { messageId: string; scheduledAt: number; undoDelaySec: number }) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [undoDelaySec, setUndoDelaySec] = useState(5);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setTo(defaults?.to || "");
      setCc("");
      setSubject(defaults?.subject || "");
      setBody("");
      setAttachments([]);
      setError(null);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, defaults]);

  async function handleFileSelect(files: FileList | null) {
    if (!files) return;
    const next: PendingAttachment[] = [];
    for (const file of Array.from(files)) {
      const buf = await file.arrayBuffer();
      let binary = "";
      const bytes = new Uint8Array(buf);
      for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]!);
      }
      next.push({
        filename: file.name,
        contentType: file.type || "application/octet-stream",
        contentBase64: btoa(binary),
        sizeBytes: file.size,
      });
    }
    setAttachments((prev) => [...prev, ...next].slice(0, 20));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const toList = to
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const ccList = cc
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    if (toList.length === 0) {
      setError("At least one recipient email is required.");
      return;
    }

    setSending(true);
    try {
      const res = await fetch("/api/v1/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mailboxId,
          from: fromAddress,
          to: toList,
          ...(ccList.length ? { cc: ccList } : {}),
          subject,
          text: body,
          ...(defaults?.inReplyTo ? { inReplyTo: defaults.inReplyTo } : {}),
          ...(defaults?.references?.length ? { references: defaults.references } : {}),
          undoDelaySec,
          attachments: attachments.map((a) => ({
            filename: a.filename,
            contentType: a.contentType,
            contentBase64: a.contentBase64,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message || "Failed to send message");
        return;
      }
      onQueued({
        messageId: data.messageId,
        scheduledAt: data.scheduledAt,
        undoDelaySec,
      });
      onClose();
    } catch {
      setError("Network error while sending");
    } finally {
      setSending(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="m-auto w-full max-w-2xl rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0 text-[var(--fg-primary)] shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
        <h2 className="text-sm font-semibold">New Message</h2>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3 p-5">
        {error && (
          <div className="rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
            {error}
          </div>
        )}

        <div className="text-xs text-[var(--fg-muted)]">
          From: <span className="font-mono text-[var(--fg-primary)]">{fromAddress}</span>
        </div>

        <input
          type="text"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          required
          placeholder="To (comma-separated emails)"
          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
        />

        <input
          type="text"
          value={cc}
          onChange={(e) => setCc(e.target.value)}
          placeholder="CC (optional)"
          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
        />

        <input
          type="text"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Subject"
          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
        />

        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={10}
          placeholder="Write your message..."
          className="w-full resize-y rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-sm"
        />

        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {attachments.map((att, idx) => (
              <span
                key={`${att.filename}-${idx}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs"
              >
                {att.filename} ({Math.ceil(att.sizeBytes / 1024)} KB)
                <button
                  type="button"
                  onClick={() => setAttachments((p) => p.filter((_, i) => i !== idx))}
                  className="text-[var(--fg-muted)] hover:text-[var(--danger)]"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex items-center gap-3">
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-elevated)]">
              <Paperclip className="h-3.5 w-3.5" />
              Attach
              <input
                type="file"
                multiple
                className="sr-only"
                onChange={(e) => void handleFileSelect(e.target.files)}
              />
            </label>

            <label className="flex items-center gap-1.5 text-xs text-[var(--fg-muted)]">
              Undo window:
              <select
                value={undoDelaySec}
                onChange={(e) => setUndoDelaySec(Number(e.target.value))}
                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-xs text-[var(--fg-primary)]"
              >
                <option value={0}>Instant</option>
                <option value={5}>5s</option>
                <option value={10}>10s</option>
                <option value={30}>30s</option>
              </select>
            </label>
          </div>

          <button
            type="submit"
            disabled={sending}
            className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {sending ? "Queuing..." : "Send"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
