"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Bell, CheckCheck, Settings } from "lucide-react";

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  linkUrl: string;
  readAt: number | null;
  createdAt: number;
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const load = useCallback(async () => {
    const res = await fetch("/api/v1/notifications?limit=25");
    if (!res.ok) return;
    const data = await res.json();
    const count = data.unreadCount || 0;
    setItems(data.items || []);
    setUnreadCount(count);
    // Update PWA App Badge on supported mobile/desktop browsers
    if (typeof navigator !== "undefined" && "setAppBadge" in navigator) {
      const nav = navigator as Navigator & {
        setAppBadge?: (n?: number) => Promise<void>;
        clearAppBadge?: () => Promise<void>;
      };
      if (count > 0) void nav.setAppBadge?.(count).catch(() => {});
      else void nav.clearAppBadge?.().catch(() => {});
    }
  }, []);

  useEffect(() => {
    void load();
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/api/ws`);
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as { type?: string };
        if (msg.type === "notification.new") {
          void load();
        }
      } catch {
        // ignore
      }
    };
    return () => ws.close();
  }, [load]);

  async function markAllRead() {
    await fetch("/api/v1/notifications/read-all", { method: "POST" });
    setUnreadCount(0);
    setItems((prev) => prev.map((n) => ({ ...n, readAt: n.readAt ?? Date.now() })));
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        title="Notifications"
        aria-label="Notifications"
        className="relative flex h-8 w-8 items-center justify-center rounded-lg text-[var(--fg-muted)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)]"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold text-[var(--accent-fg)]">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-10 z-40 w-80 overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl sm:w-96">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-2.5">
              <span className="text-xs font-semibold">Notifications</span>
              <div className="flex items-center gap-2">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void markAllRead()}
                    className="flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    Mark all read
                  </button>
                )}
                <Link
                  href="/settings/notifications"
                  onClick={() => setOpen(false)}
                  title="Notification Settings"
                  className="rounded p-1 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
                >
                  <Settings className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>

            <div className="max-h-96 divide-y divide-[var(--border-subtle)] overflow-y-auto">
              {items.length === 0 ? (
                <div className="p-6 text-center text-xs text-[var(--fg-muted)]">
                  You&apos;re all caught up.
                </div>
              ) : (
                items.map((n) => (
                  <Link
                    key={n.id}
                    href={n.linkUrl || "/calendar"}
                    onClick={() => setOpen(false)}
                    className={`block px-4 py-3 text-xs transition hover:bg-[var(--bg-elevated)] ${
                      n.readAt ? "opacity-75" : "bg-[var(--accent-soft)]/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--fg-primary)]">{n.title}</span>
                      <span className="shrink-0 text-[10px] text-[var(--fg-muted)]">
                        {new Date(n.createdAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    {n.body && <p className="mt-0.5 text-[var(--fg-muted)]">{n.body}</p>}
                  </Link>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
