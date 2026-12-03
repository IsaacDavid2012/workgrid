import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] p-6">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-center shadow-lg">
        <p className="font-mono text-xs font-semibold text-[var(--accent)]">404</p>
        <h1 className="mt-1 text-lg font-semibold text-[var(--fg-primary)]">
          Page not found
        </h1>
        <p className="mt-2 text-sm text-[var(--fg-muted)]">
          The page or shared link you requested does not exist or has expired.
        </p>
        <div className="mt-5 flex justify-center gap-3">
          <Link
            href="/mail"
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)]"
          >
            Open Workspace
          </Link>
          <Link
            href="/welcome"
            className="rounded-lg border border-[var(--border-subtle)] px-4 py-2 text-sm font-medium text-[var(--fg-primary)] hover:bg-[var(--bg-elevated)]"
          >
            Learn More
          </Link>
        </div>
      </div>
    </div>
  );
}
