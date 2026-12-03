import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { getDb } from "@/db/index";
import { notes } from "@/db/schema";
import { getBranding } from "@/modules/branding/service";
import { renderSafeMarkdown } from "@/modules/notes/markdown";

export const dynamic = "force-dynamic";

export default async function PublicSharedNotePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const db = getDb();
  const note = db.select().from(notes).where(eq(notes.shareToken, token)).get();

  if (!note || note.isTrashed) notFound();
  if (note.shareExpiresAt && note.shareExpiresAt <= Date.now()) notFound();

  const branding = getBranding();
  const safeHtml = renderSafeMarkdown(note.contentMd);

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] px-4 py-8">
      <div className="mx-auto max-w-3xl overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl">
        <header className="flex items-center justify-between border-b border-[var(--border-subtle)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent)] text-xs font-bold text-[var(--accent-fg)]">
              {(branding.appName[0] || "W").toUpperCase()}
            </div>
            <span className="text-sm font-semibold">{branding.appName}</span>
          </div>
          <span className="text-xs text-[var(--fg-muted)]">Shared Note</span>
        </header>

        <article className="p-6 sm:p-8">
          <h1 className="text-2xl font-bold tracking-tight">{note.title}</h1>
          <p className="mt-1 text-xs text-[var(--fg-muted)]">
            Updated {new Date(note.updatedAt).toLocaleDateString()}
          </p>
          <div
            className="mt-6 space-y-3 text-sm leading-relaxed"
            dangerouslySetInnerHTML={{ __html: safeHtml }}
          />
        </article>
      </div>
    </div>
  );
}
