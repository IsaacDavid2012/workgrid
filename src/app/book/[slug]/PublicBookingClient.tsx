"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock, Globe, MapPin } from "lucide-react";
import type { BrandingPublic } from "@/modules/branding/service";

interface BookingMeta {
  slug: string;
  title: string;
  description: string;
  durationMinutes: number;
  location: string;
  hostName: string;
  hostTimeZone: string;
}

interface SlotItem {
  startsAt: number;
  endsAt: number;
}

export function PublicBookingClient({
  branding,
  bookingType,
}: {
  branding: BrandingPublic;
  bookingType: BookingMeta;
}) {
  const [guestTz, setGuestTz] = useState("UTC");
  const [dateYmd, setDateYmd] = useState(() => {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    return tomorrow.toISOString().slice(0, 10);
  });
  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<SlotItem | null>(null);
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestNotes, setGuestNotes] = useState("");
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{
    startsAt: number;
    cancelUrl: string;
  } | null>(null);

  useEffect(() => {
    setGuestTz(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  }, []);

  useEffect(() => {
    setLoadingSlots(true);
    setSelectedSlot(null);
    fetch(`/api/v1/public/book/${bookingType.slug}/slots?date=${dateYmd}`)
      .then((r) => (r.ok ? r.json() : { slots: [] }))
      .then((d) => setSlots(d.slots || []))
      .finally(() => setLoadingSlots(false));
  }, [bookingType.slug, dateYmd]);

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSlot) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/v1/public/book/${bookingType.slug}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          guestName,
          guestEmail,
          guestNotes,
          startsAt: selectedSlot.startsAt,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message || "Could not complete booking");
        return;
      }
      setConfirmed({
        startsAt: data.booking.startsAt,
        cancelUrl: data.cancelUrl,
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] p-4">
      <div className="w-full max-w-3xl overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl">
        <div className="flex items-center gap-3 border-b border-[var(--border-subtle)] px-6 py-4">
          {branding.hasLogo ? (
            <img
              src={`/api/branding/asset/logo?v=${branding.updatedAt}`}
              alt={branding.appName}
              className="max-h-8 object-contain"
            />
          ) : (
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent)] text-sm font-bold text-[var(--accent-fg)]">
              {(branding.appName[0] || "W").toUpperCase()}
            </div>
          )}
          <div>
            <div className="text-sm font-semibold">{branding.appName}</div>
            {branding.tagline && (
              <div className="text-xs text-[var(--fg-muted)]">{branding.tagline}</div>
            )}
          </div>
        </div>

        {confirmed ? (
          <div className="p-8 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-[var(--success)]" />
            <h1 className="mt-4 text-xl font-semibold">Booking Confirmed!</h1>
            <p className="mt-2 text-sm text-[var(--fg-muted)]">
              {bookingType.title} with {bookingType.hostName}
            </p>
            <p className="mt-1 font-medium">
              {new Date(confirmed.startsAt).toLocaleString(undefined, {
                timeZone: guestTz,
                dateStyle: "full",
                timeStyle: "short",
              })}{" "}
              ({guestTz})
            </p>
            <div className="mt-6">
              <a
                href={confirmed.cancelUrl}
                className="text-xs text-[var(--danger)] hover:underline"
              >
                Need to cancel this booking?
              </a>
            </div>
          </div>
        ) : (
          <div className="grid gap-6 p-6 md:grid-cols-2">
            {/* Left Info */}
            <div className="space-y-3">
              <div className="text-xs font-medium uppercase tracking-wide text-[var(--fg-muted)]">
                {bookingType.hostName}
              </div>
              <h1 className="text-xl font-semibold">{bookingType.title}</h1>
              {bookingType.description && (
                <p className="text-sm text-[var(--fg-muted)]">{bookingType.description}</p>
              )}
              <div className="space-y-1.5 pt-2 text-xs text-[var(--fg-muted)]">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-[var(--accent)]" />
                  {bookingType.durationMinutes} minutes
                </div>
                {bookingType.location && (
                  <div className="flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-[var(--accent)]" />
                    {bookingType.location}
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <Globe className="h-4 w-4 text-[var(--accent)]" />
                  Times shown in {guestTz}
                </div>
              </div>
            </div>

            {/* Right Picker & Form */}
            <div className="space-y-4">
              {error && (
                <div className="rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
                  {error}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--fg-muted)]">
                  Select Date
                </label>
                <input
                  type="date"
                  value={dateYmd}
                  onChange={(e) => setDateYmd(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <div className="mb-1.5 text-xs font-medium text-[var(--fg-muted)]">
                  Available Times
                </div>
                {loadingSlots ? (
                  <div className="text-xs text-[var(--fg-muted)]">Checking availability...</div>
                ) : slots.length === 0 ? (
                  <div className="rounded-lg border border-[var(--border-subtle)] p-3 text-xs text-[var(--fg-muted)]">
                    No open slots on this date. Try another day.
                  </div>
                ) : (
                  <div className="grid max-h-44 grid-cols-3 gap-1.5 overflow-y-auto">
                    {slots.map((s) => {
                      const active = selectedSlot?.startsAt === s.startsAt;
                      return (
                        <button
                          key={s.startsAt}
                          type="button"
                          onClick={() => setSelectedSlot(s)}
                          className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                            active
                              ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                              : "border-[var(--border-subtle)] hover:border-[var(--accent)]"
                          }`}
                        >
                          {new Date(s.startsAt).toLocaleTimeString([], {
                            timeZone: guestTz,
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {selectedSlot && (
                <form onSubmit={handleConfirm} className="space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
                  <input
                    type="text"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    required
                    placeholder="Your Name"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
                  />
                  <input
                    type="email"
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    required
                    placeholder="Your Email"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
                  />
                  <textarea
                    value={guestNotes}
                    onChange={(e) => setGuestNotes(e.target.value)}
                    rows={2}
                    placeholder="Optional notes..."
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--accent-fg)] disabled:opacity-50"
                  >
                    {submitting ? "Confirming..." : "Confirm Booking"}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
