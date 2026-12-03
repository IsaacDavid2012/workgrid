"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Calendar,
  FileText,
  FolderOpen,
  Mail,
  Palette,
  Rss,
  Search,
  Shield,
  Users,
  Activity,
} from "lucide-react";

interface PaletteItem {
  id: string;
  label: string;
  section: string;
  href: string;
  shortcut?: string;
  adminOnly?: boolean;
  icon: React.ComponentType<{ className?: string }>;
}

const ITEMS: PaletteItem[] = [
  { id: "mail", label: "Go to Mail", section: "Workspace", href: "/mail", shortcut: "g i", icon: Mail },
  { id: "calendar", label: "Go to Calendar", section: "Workspace", href: "/calendar", shortcut: "g c", icon: Calendar },
  { id: "notes", label: "Go to Notes", section: "Workspace", href: "/notes", shortcut: "g n", icon: FileText },
  { id: "rss", label: "Go to RSS Feeds", section: "Workspace", href: "/rss", shortcut: "g r", icon: Rss },
  { id: "files", label: "Go to Files", section: "Workspace", href: "/files", icon: FolderOpen },
  { id: "contacts", label: "Go to Contacts", section: "Workspace", href: "/contacts", icon: Users },
  { id: "security", label: "Security (Passkeys, 2FA, API Keys)", section: "Settings", href: "/settings/security", icon: Shield },
  { id: "branding", label: "Admin: White-Label Branding", section: "Admin", href: "/admin/branding", adminOnly: true, icon: Palette },
  { id: "audit", label: "Admin: Audit Logs & Jobs", section: "Admin", href: "/admin/audit", adminOnly: true, icon: Activity },
];

export function CommandPalette({
  open,
  onClose,
  isAdmin,
}: {
  open: boolean;
  onClose: () => void;
  isAdmin: boolean;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [searchHits, setSearchHits] = useState<PaletteItem[]>([]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setSearchHits([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/v1/search?q=${encodeURIComponent(q)}`);
        if (!res.ok) return;
        const data = (await res.json()) as {
          notes?: Array<{ id: string; title: string; href: string }>;
          rss?: Array<{ id: string; title: string; href: string }>;
          mail?: Array<{ id: string; title: string; href: string }>;
        };
        const hits: PaletteItem[] = [
          ...(data.notes ?? []).map((n) => ({
            id: `note:${n.id}`,
            label: n.title,
            section: "Note",
            href: n.href,
            icon: FileText,
          })),
          ...(data.rss ?? []).map((r) => ({
            id: `rss:${r.id}`,
            label: r.title,
            section: "RSS",
            href: r.href,
            icon: Rss,
          })),
          ...(data.mail ?? []).map((m) => ({
            id: `mail:${m.id}`,
            label: m.title,
            section: "Mail",
            href: m.href,
            icon: Mail,
          })),
        ];
        setSearchHits(hits);
      } catch {
        // ignore search errors
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [query]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const navMatches = ITEMS.filter((item) => {
      if (item.adminOnly && !isAdmin) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.section.toLowerCase().includes(q)
      );
    });
    return [...searchHits, ...navMatches];
  }, [query, isAdmin, searchHits]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setQuery("");
      setSelectedIdx(0);
      if (!dialog.open) dialog.showModal();
      setTimeout(() => inputRef.current?.focus(), 10);
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  function activate(item: PaletteItem) {
    onClose();
    router.push(item.href);
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="m-auto w-full max-w-lg rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0 text-[var(--fg-primary)] shadow-2xl"
    >
      <div className="flex items-center gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
        <Search className="h-4 w-4 text-[var(--fg-muted)]" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setSelectedIdx((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter" && filtered[selectedIdx]) {
              e.preventDefault();
              activate(filtered[selectedIdx]);
            }
          }}
          placeholder="Search workspace or jump to..."
          className="w-full bg-transparent text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] focus:outline-none"
        />
        <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--fg-muted)]">
          ESC
        </kbd>
      </div>

      <div className="max-h-80 overflow-y-auto p-2">
        {filtered.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-[var(--fg-muted)]">
            No matching commands
          </p>
        ) : (
          filtered.map((item, idx) => {
            const Icon = item.icon;
            const active = idx === selectedIdx;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => activate(item)}
                onMouseEnter={() => setSelectedIdx(idx)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm transition ${
                  active
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "text-[var(--fg-primary)] hover:bg-[var(--bg-elevated)]"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-xs text-[var(--fg-muted)]">{item.section}</span>
                  {item.shortcut && (
                    <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--fg-muted)]">
                      {item.shortcut}
                    </kbd>
                  )}
                </span>
              </button>
            );
          })
        )}
      </div>
    </dialog>
  );
}
