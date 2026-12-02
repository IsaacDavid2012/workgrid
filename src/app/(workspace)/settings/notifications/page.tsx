"use client";

import { useEffect, useState } from "react";
import { Bell, Smartphone } from "lucide-react";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export default function NotificationSettingsPage() {
  const [dailyDigestEnabled, setDailyDigestEnabled] = useState(true);
  const [dailyDigestTime, setDailyDigestTime] = useState("08:00");
  const [remindersText, setRemindersText] = useState("120, 30, 5");
  const [newMailPush, setNewMailPush] = useState(true);
  const [skipAllDayReminders, setSkipAllDayReminders] = useState(true);
  const [timeZone, setTimeZone] = useState("UTC");
  const [status, setStatus] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    fetch("/api/v1/notifications/prefs")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.prefs) return;
        setDailyDigestEnabled(d.prefs.dailyDigestEnabled);
        setDailyDigestTime(d.prefs.dailyDigestTime);
        setRemindersText((d.prefs.eventReminders || [120, 30, 5]).join(", "));
        setNewMailPush(d.prefs.newMailPush);
        setSkipAllDayReminders(d.prefs.skipAllDayReminders);
        setTimeZone(d.prefs.timeZone || "UTC");
      });
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);
    const offsets = remindersText
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 0);

    const res = await fetch("/api/v1/notifications/prefs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dailyDigestEnabled,
        dailyDigestTime,
        eventReminders: offsets,
        newMailPush,
        skipAllDayReminders,
        timeZone,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatus({ kind: "err", text: data?.error?.message || "Failed to save preferences" });
      return;
    }
    setStatus({ kind: "ok", text: "Notification preferences saved." });
  }

  async function handleEnableWebPush() {
    setStatus(null);
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        setStatus({ kind: "err", text: "Web Push is not supported in this browser (HTTPS required)." });
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setStatus({ kind: "err", text: "Notification permission was denied." });
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;

      const keyRes = await fetch("/api/v1/push/vapid-public-key");
      const { publicKey } = await keyRes.json();

      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
      });

      const subJson = sub.toJSON();
      const saveRes = await fetch("/api/v1/push/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: subJson.endpoint,
          keys: subJson.keys,
        }),
      });
      if (!saveRes.ok) {
        setStatus({ kind: "err", text: "Failed to save push subscription" });
        return;
      }
      setStatus({ kind: "ok", text: "Web Push notifications enabled for this device!" });
    } catch (err) {
      setStatus({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not enable Web Push",
      });
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center gap-3">
        <Bell className="h-6 w-6 text-[var(--accent)]" />
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Notifications & Digest</h1>
          <p className="text-sm text-[var(--fg-muted)]">
            Built-in Web Push (VAPID), daily morning digest, and 2h/30m/5m event reminders.
          </p>
        </div>
      </div>

      {status && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            status.kind === "ok"
              ? "border-[var(--success)]/30 bg-[var(--success-soft)] text-[var(--success)]"
              : "border-[var(--danger)]/30 bg-[var(--danger-soft)] text-[var(--danger)]"
          }`}
        >
          {status.text}
        </div>
      )}

      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Smartphone className="h-5 w-5 text-[var(--accent)]" />
            <div>
              <h2 className="text-sm font-semibold">Device Push Notifications</h2>
              <p className="text-xs text-[var(--fg-muted)]">
                Works on desktop browsers, Android Chrome, and installed iOS 16.4+ PWAs.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleEnableWebPush()}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-fg)]"
          >
            Enable on This Device
          </button>
        </div>
      </section>

      <form
        onSubmit={handleSave}
        className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
      >
        <label className="flex items-center justify-between text-sm">
          <span>Daily Morning Digest (today&apos;s events + unread email)</span>
          <input
            type="checkbox"
            checked={dailyDigestEnabled}
            onChange={(e) => setDailyDigestEnabled(e.target.checked)}
          />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--fg-muted)]">
              Digest Time (24h)
            </label>
            <input
              type="time"
              value={dailyDigestTime}
              onChange={(e) => setDailyDigestTime(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--fg-muted)]">
              IANA Time Zone
            </label>
            <input
              type="text"
              value={timeZone}
              onChange={(e) => setTimeZone(e.target.value)}
              placeholder="Asia/Singapore"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--fg-muted)]">
            Event Reminder Offsets (minutes before start, comma-separated)
          </label>
          <input
            type="text"
            value={remindersText}
            onChange={(e) => setRemindersText(e.target.value)}
            placeholder="120, 30, 5"
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-sm"
          />
        </div>

        <label className="flex items-center justify-between text-sm">
          <span>Skip proximity reminders for all-day events</span>
          <input
            type="checkbox"
            checked={skipAllDayReminders}
            onChange={(e) => setSkipAllDayReminders(e.target.checked)}
          />
        </label>

        <label className="flex items-center justify-between text-sm">
          <span>Instant push on new inbox email</span>
          <input
            type="checkbox"
            checked={newMailPush}
            onChange={(e) => setNewMailPush(e.target.checked)}
          />
        </label>

        <button
          type="submit"
          className="rounded-lg bg-[var(--accent)] px-5 py-2 text-sm font-medium text-[var(--accent-fg)]"
        >
          Save Preferences
        </button>
      </form>
    </div>
  );
}
