"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Link2,
  MapPin,
  Plus,
  Repeat,
  Trash2,
  Upload,
} from "lucide-react";

interface OccurrenceItem {
  eventId: string;
  occurrenceId: string;
  title: string;
  description: string;
  location: string;
  color: string;
  startsAt: number;
  endsAt: number;
  allDay: boolean;
  rrule: string | null;
}

interface BookingTypeItem {
  id: string;
  slug: string;
  title: string;
  description: string;
  durationMinutes: number;
  location: string;
  active: boolean;
}

type ViewMode = "agenda" | "day" | "week" | "month" | "booking";

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

function addDays(d: Date, days: number): Date {
  const copy = new Date(d);
  copy.setDate(copy.getDate() + days);
  return copy;
}

export function CalendarWorkspace() {
  const [view, setView] = useState<ViewMode>("agenda");
  const [anchorDate, setAnchorDate] = useState<Date>(() => startOfDay(new Date()));
  const [events, setEvents] = useState<OccurrenceItem[]>([]);
  const [bookingTypes, setBookingTypes] = useState<BookingTypeItem[]>([]);
  const [feedToken, setFeedToken] = useState<string | null>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Create event modal state
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [dateStr, setDateStr] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("10:00");
  const [allDay, setAllDay] = useState(false);
  const [location, setLocation] = useState("");
  const [rrule, setRrule] = useState("");
  const [color, setColor] = useState("#2563eb");

  // Create booking type state
  const [btSlug, setBtSlug] = useState("intro-30");
  const [btTitle, setBtTitle] = useState("30-Minute Intro Call");
  const [btDuration, setBtDuration] = useState(30);
  const [btLocation, setBtLocation] = useState("");

  // Default to month on desktop, agenda on phone
  useEffect(() => {
    if (window.innerWidth >= 1024) {
      setView("month");
    }
  }, []);

  const { rangeStart, rangeEnd } = useMemo(() => {
    if (view === "day") {
      const s = startOfDay(anchorDate).getTime();
      return { rangeStart: s, rangeEnd: s + 24 * 60 * 60 * 1000 };
    }
    if (view === "week") {
      const dow = anchorDate.getDay();
      const s = addDays(anchorDate, -dow).getTime();
      return { rangeStart: s, rangeEnd: s + 7 * 24 * 60 * 60 * 1000 };
    }
    if (view === "month") {
      const first = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
      const gridStart = addDays(first, -first.getDay()).getTime();
      return { rangeStart: gridStart, rangeEnd: gridStart + 42 * 24 * 60 * 60 * 1000 };
    }
    // Agenda: next 30 days
    const s = startOfDay(anchorDate).getTime();
    return { rangeStart: s, rangeEnd: s + 30 * 24 * 60 * 60 * 1000 };
  }, [view, anchorDate]);

  const loadEvents = useCallback(async () => {
    const res = await fetch(
      `/api/v1/calendar/events?start=${rangeStart}&end=${rangeEnd}&expand=true`,
    );
    if (res.ok) {
      const data = await res.json();
      setEvents(data.items || []);
    }
  }, [rangeStart, rangeEnd]);

  const loadMeta = useCallback(async () => {
    const [btRes, prefRes] = await Promise.all([
      fetch("/api/v1/booking-types"),
      fetch("/api/v1/notifications/prefs"),
    ]);
    if (btRes.ok) setBookingTypes((await btRes.json()).items || []);
    if (prefRes.ok) {
      const p = await prefRes.json();
      setFeedToken(p?.prefs?.calendarFeedToken || null);
    }
  }, []);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);
    const startsAt = allDay
      ? Date.parse(`${dateStr}T00:00:00Z`)
      : new Date(`${dateStr}T${startTime}:00`).getTime();
    const endsAt = allDay
      ? startsAt + 24 * 60 * 60 * 1000
      : new Date(`${dateStr}T${endTime}:00`).getTime();

    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const res = await fetch("/api/v1/calendar/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        location,
        color,
        startsAt,
        endsAt,
        allDay,
        timeZone: tz,
        rrule: rrule || null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatus({ kind: "err", text: data?.error?.message || "Failed to create event" });
      return;
    }
    setTitle("");
    setLocation("");
    setRrule("");
    setCreating(false);
    setStatus({ kind: "ok", text: "Event created." });
    await loadEvents();
  }

  async function handleDeleteEvent(eventId: string) {
    await fetch(`/api/v1/calendar/events/${eventId}`, { method: "DELETE" });
    await loadEvents();
  }

  async function handleIcsImport(file: File | null) {
    if (!file) return;
    setStatus(null);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/v1/calendar/import", { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok) {
      setStatus({ kind: "err", text: data?.error?.message || "ICS import failed" });
      return;
    }
    setStatus({
      kind: "ok",
      text: `Imported ${data.imported} new, updated ${data.updated}, overrides ${data.overrides}.`,
    });
    await loadEvents();
  }

  async function handleCreateBookingType(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);
    const res = await fetch("/api/v1/booking-types", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slug: btSlug,
        title: btTitle,
        durationMinutes: btDuration,
        location: btLocation,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatus({ kind: "err", text: data?.error?.message || "Could not create booking page" });
      return;
    }
    setStatus({ kind: "ok", text: `Booking page /book/${data.bookingType.slug} created.` });
    await loadMeta();
  }

  function shiftDate(dir: -1 | 1) {
    if (view === "month") {
      setAnchorDate(new Date(anchorDate.getFullYear(), anchorDate.getMonth() + dir, 1));
    } else if (view === "week") {
      setAnchorDate(addDays(anchorDate, dir * 7));
    } else {
      setAnchorDate(addDays(anchorDate, dir));
    }
  }

  const monthDays = useMemo(() => {
    const first = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
    const start = addDays(first, -first.getDay());
    return Array.from({ length: 42 }, (_, i) => addDays(start, i));
  }, [anchorDate]);

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => shiftDate(-1)}
            className="rounded-lg border border-[var(--border-subtle)] p-1.5 hover:bg-[var(--bg-elevated)]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setAnchorDate(startOfDay(new Date()))}
            className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--bg-elevated)]"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => shiftDate(1)}
            className="rounded-lg border border-[var(--border-subtle)] p-1.5 hover:bg-[var(--bg-elevated)]"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <h1 className="ml-2 text-sm font-semibold">
            {anchorDate.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5 text-xs">
            {(["agenda", "day", "week", "month", "booking"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setView(m)}
                className={`rounded-md px-2.5 py-1 capitalize transition ${
                  view === m
                    ? "bg-[var(--accent)] font-medium text-[var(--accent-fg)]"
                    : "text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-elevated)]">
            <Upload className="h-3.5 w-3.5" />
            Import .ics
            <input
              type="file"
              accept=".ics,text/calendar"
              className="sr-only"
              onChange={(e) => void handleIcsImport(e.target.files?.[0] ?? null)}
            />
          </label>

          <button
            type="button"
            onClick={() => setCreating((p) => !p)}
            className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)]"
          >
            <Plus className="h-3.5 w-3.5" />
            New Event
          </button>
        </div>
      </div>

      {status && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs ${
            status.kind === "ok"
              ? "border-[var(--success)]/30 bg-[var(--success-soft)] text-[var(--success)]"
              : "border-[var(--danger)]/30 bg-[var(--danger-soft)] text-[var(--danger)]"
          }`}
        >
          {status.text}
        </div>
      )}

      {/* New Event Form */}
      {creating && (
        <form
          onSubmit={handleCreateEvent}
          className="grid gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:grid-cols-3"
        >
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            placeholder="Event title"
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm sm:col-span-2"
          />
          <input
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Location or video link"
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
          />
          <input
            type="date"
            value={dateStr}
            onChange={(e) => setDateStr(e.target.value)}
            required
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
          />
          {!allDay && (
            <>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
            </>
          )}
          <select
            value={rrule}
            onChange={(e) => setRrule(e.target.value)}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
          >
            <option value="">Does not repeat</option>
            <option value="FREQ=DAILY">Daily</option>
            <option value="FREQ=WEEKLY">Weekly</option>
            <option value="FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR">Every weekday (Mon–Fri)</option>
            <option value="FREQ=MONTHLY">Monthly</option>
            <option value="FREQ=YEARLY">Yearly</option>
          </select>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
            All-day event
          </label>
          <div className="flex items-center justify-end gap-2">
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="h-8 w-8 rounded border border-[var(--border-subtle)]"
            />
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[var(--accent)] px-4 py-1.5 text-xs font-medium text-[var(--accent-fg)]"
            >
              Save Event
            </button>
          </div>
        </form>
      )}

      {/* Booking Pages Tab */}
      {view === "booking" ? (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateBookingType}
            className="grid gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:grid-cols-4"
          >
            <input
              type="text"
              value={btTitle}
              onChange={(e) => setBtTitle(e.target.value)}
              required
              placeholder="Meeting Title"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
            <input
              type="text"
              value={btSlug}
              onChange={(e) => setBtSlug(e.target.value)}
              required
              placeholder="url-slug"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-sm"
            />
            <select
              value={btDuration}
              onChange={(e) => setBtDuration(Number(e.target.value))}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            >
              <option value={15}>15 minutes</option>
              <option value={30}>30 minutes</option>
              <option value={45}>45 minutes</option>
              <option value={60}>60 minutes</option>
            </select>
            <button
              type="submit"
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)]"
            >
              Create Booking Page
            </button>
            <input
              type="text"
              value={btLocation}
              onChange={(e) => setBtLocation(e.target.value)}
              placeholder="Location / Zoom / Meet URL (optional)"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm sm:col-span-4"
            />
          </form>

          <div className="grid gap-3 sm:grid-cols-2">
            {bookingTypes.map((bt) => (
              <div
                key={bt.id}
                className="flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold">{bt.title}</h3>
                    <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                      {bt.durationMinutes} min
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-xs text-[var(--fg-muted)]">/book/{bt.slug}</p>
                </div>
                <div className="mt-4 flex items-center gap-2">
                  <a
                    href={`/book/${bt.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-elevated)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open Public Page
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      const url = `${window.location.origin}/book/${bt.slug}`;
                      void navigator.clipboard.writeText(url);
                      setStatus({ kind: "ok", text: `Copied ${url}` });
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs hover:bg-[var(--bg-elevated)]"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy Link
                  </button>
                </div>
              </div>
            ))}
          </div>

          {feedToken && (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-xs">
              <div className="flex items-center gap-2 font-semibold">
                <Link2 className="h-4 w-4 text-[var(--accent)]" />
                Read-Only Subscribable iCalendar (.ics) Feed
              </div>
              <code className="mt-2 block break-all rounded-lg bg-[var(--bg-elevated)] px-3 py-2 font-mono">
                {`${typeof window !== "undefined" ? window.location.origin : ""}/api/v1/calendar/feed/${feedToken}.ics`}
              </code>
            </div>
          )}
        </div>
      ) : view === "month" ? (
        /* Month Grid View */
        <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="grid grid-cols-7 border-b border-[var(--border-subtle)] text-center text-[11px] font-medium text-[var(--fg-muted)]">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <div key={d} className="py-2">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-[var(--border-subtle)]">
            {monthDays.map((day) => {
              const dayStart = startOfDay(day).getTime();
              const dayEnd = dayStart + 24 * 60 * 60 * 1000;
              const dayEvents = events.filter(
                (e) => e.startsAt < dayEnd && e.endsAt > dayStart,
              );
              const isCurrentMonth = day.getMonth() === anchorDate.getMonth();
              const isToday = dayStart === startOfDay(new Date()).getTime();

              return (
                <div
                  key={dayStart}
                  className={`min-h-24 p-1.5 ${isCurrentMonth ? "" : "opacity-40"}`}
                >
                  <div
                    className={`mb-1 inline-flex h-6 w-6 items-center justify-center rounded-full text-xs ${
                      isToday
                        ? "bg-[var(--accent)] font-bold text-[var(--accent-fg)]"
                        : "text-[var(--fg-muted)]"
                    }`}
                  >
                    {day.getDate()}
                  </div>
                  <div className="space-y-1">
                    {dayEvents.slice(0, 3).map((ev) => (
                      <div
                        key={ev.occurrenceId}
                        className="truncate rounded px-1.5 py-0.5 text-[11px] font-medium text-white"
                        style={{ backgroundColor: ev.color }}
                        title={ev.title}
                      >
                        {!ev.allDay &&
                          `${new Date(ev.startsAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })} `}
                        {ev.title}
                      </div>
                    ))}
                    {dayEvents.length > 3 && (
                      <div className="text-[10px] text-[var(--fg-muted)]">
                        +{dayEvents.length - 3} more
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Agenda / Day / Week List View */
        <div className="divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          {events.length === 0 ? (
            <div className="p-10 text-center text-sm text-[var(--fg-muted)]">
              <CalendarIcon className="mx-auto mb-2 h-8 w-8 opacity-40" />
              No events in this {view} range.
            </div>
          ) : (
            events.map((ev) => (
              <div
                key={ev.occurrenceId}
                className="flex items-start justify-between gap-3 px-4 py-3.5"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    className="mt-1 h-3 w-3 shrink-0 rounded-full"
                    style={{ backgroundColor: ev.color }}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold">{ev.title}</span>
                      {ev.rrule && <Repeat className="h-3.5 w-3.5 text-[var(--fg-muted)]" />}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-3 text-xs text-[var(--fg-muted)]">
                      <span className="flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" />
                        {new Date(ev.startsAt).toLocaleDateString()}{" "}
                        {ev.allDay
                          ? "(All day)"
                          : `${new Date(ev.startsAt).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })} – ${new Date(ev.endsAt).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}`}
                      </span>
                      {ev.location && (
                        <span className="flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5" />
                          {ev.location}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteEvent(ev.eventId)}
                  title="Delete event"
                  className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
