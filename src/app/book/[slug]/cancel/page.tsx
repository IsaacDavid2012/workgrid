"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

function CancelInner() {
  const params = useSearchParams();
  const token = params.get("token") || "";
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCancel() {
    setError(null);
    const res = await fetch("/api/v1/public/book/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message || "Could not cancel booking");
      return;
    }
    setDone(true);
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] p-4">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-center shadow-xl">
        <h1 className="text-lg font-semibold">Cancel Booking</h1>
        {done ? (
          <p className="mt-3 text-sm text-[var(--success)]">
            Your booking has been cancelled and removed from the calendar.
          </p>
        ) : (
          <>
            <p className="mt-2 text-sm text-[var(--fg-muted)]">
              Are you sure you want to cancel this scheduled booking?
            </p>
            {error && <p className="mt-3 text-xs text-[var(--danger)]">{error}</p>}
            <button
              type="button"
              disabled={!token}
              onClick={() => void handleCancel()}
              className="mt-5 rounded-lg bg-[var(--danger)] px-5 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              Confirm Cancellation
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default function CancelBookingPage() {
  return (
    <Suspense fallback={null}>
      <CancelInner />
    </Suspense>
  );
}
