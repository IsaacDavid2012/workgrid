"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[workgrid] Unhandled UI error:", error);
  }, [error]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] p-6">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-center shadow-lg">
        <h1 className="text-lg font-semibold text-[var(--fg-primary)]">
          Something went wrong
        </h1>
        <p className="mt-2 text-sm text-[var(--fg-muted)]">
          An unexpected error occurred while rendering this page. Your data is safe.
        </p>
        <div className="mt-5 flex justify-center gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)]"
          >
            Try Again
          </button>
          <Link
            href="/mail"
            className="rounded-lg border border-[var(--border-subtle)] px-4 py-2 text-sm font-medium text-[var(--fg-primary)] hover:bg-[var(--bg-elevated)]"
          >
            Back to Workspace
          </Link>
        </div>
      </div>
    </div>
  );
}
