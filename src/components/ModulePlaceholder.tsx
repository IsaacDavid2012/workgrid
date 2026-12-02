import Link from "next/link";

export function ModulePlaceholder({
  title,
  phase,
  description,
}: {
  title: string;
  phase: string;
  description: string;
}) {
  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8">
      <div className="mb-3 inline-flex items-center rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-medium text-[var(--accent)]">
        {phase}
      </div>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 text-sm leading-relaxed text-[var(--fg-muted)]">{description}</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link
          href="/settings/security"
          className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)]"
        >
          Configure Security (Passkeys & 2FA)
        </Link>
        <Link
          href="/admin/branding"
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2 text-sm font-medium text-[var(--fg-primary)] transition hover:border-[var(--border-strong)]"
        >
          Customize Branding
        </Link>
      </div>
    </div>
  );
}
