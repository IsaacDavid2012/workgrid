"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Palette, Upload } from "lucide-react";
import { validateAccentColor } from "@/lib/color";
import type { BrandingPublic } from "@/modules/branding/service";

const PRESETS = ["#2563eb", "#0f766e", "#7c3aed", "#c2410c", "#be123c", "#0369a1"];

export default function AdminBrandingPage() {
  const router = useRouter();
  const [branding, setBranding] = useState<BrandingPublic | null>(null);
  const [appName, setAppName] = useState("");
  const [tagline, setTagline] = useState("");
  const [accentColor, setAccentColor] = useState("#2563eb");
  const [footerText, setFooterText] = useState("");
  const [supportUrl, setSupportUrl] = useState("");
  const [status, setStatus] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/v1/admin/branding")
      .then((r) => r.json())
      .then((d) => {
        if (d.branding) {
          setBranding(d.branding);
          setAppName(d.branding.appName);
          setTagline(d.branding.tagline);
          setAccentColor(d.branding.accentColor);
          setFooterText(d.branding.footerText || "");
          setSupportUrl(d.branding.supportUrl || "");
        }
      });
  }, []);

  const colorCheck = validateAccentColor(accentColor);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);
    setSaving(true);
    try {
      const res = await fetch("/api/v1/admin/branding", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appName,
          tagline,
          accentColor,
          footerText,
          supportUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatus({ kind: "err", text: data?.error?.message || "Failed to save branding" });
        return;
      }
      setBranding(data.branding);
      setStatus({ kind: "ok", text: "Branding saved. Manifest and theme tokens updated." });
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function handleAssetUpload(kind: "logo" | "darkLogo" | "icon", file: File | null) {
    if (!file) return;
    setStatus(null);
    const fd = new FormData();
    fd.append("kind", kind);
    fd.append("file", file);

    const res = await fetch("/api/v1/admin/branding/assets", {
      method: "POST",
      body: fd,
    });
    const data = await res.json();
    if (!res.ok) {
      setStatus({ kind: "err", text: data?.error?.message || "Upload failed" });
      return;
    }
    setBranding(data.branding);
    setStatus({
      kind: "ok",
      text:
        kind === "icon"
          ? "App icon uploaded and PWA sizes (192, 512, apple-touch-icon, favicon) generated."
          : `${kind === "logo" ? "Light" : "Dark"} logo uploaded.`,
    });
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center gap-3">
        <Palette className="h-6 w-6 text-[var(--accent)]" />
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">White-Label Branding</h1>
          <p className="text-sm text-[var(--fg-muted)]">
            Customize your workspace name, colors, logos, and PWA manifest — built-in with zero license gates.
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

      <form
        onSubmit={handleSave}
        className="space-y-5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">
              App Name
            </label>
            <input
              type="text"
              value={appName}
              onChange={(e) => setAppName(e.target.value)}
              required
              maxLength={64}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">
              Tagline
            </label>
            <input
              type="text"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              maxLength={160}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">
            Primary Accent Color (WCAG AA contrast enforced)
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="color"
              value={/^#[0-9a-fA-F]{6}$/.test(accentColor) ? accentColor : "#2563eb"}
              onChange={(e) => setAccentColor(e.target.value)}
              className="h-10 w-12 cursor-pointer rounded-lg border border-[var(--border-subtle)] bg-transparent p-1"
            />
            <input
              type="text"
              value={accentColor}
              onChange={(e) => setAccentColor(e.target.value)}
              className="w-32 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-sm"
            />
            <span
              className={`text-xs font-medium ${
                colorCheck.valid ? "text-[var(--success)]" : "text-[var(--danger)]"
              }`}
            >
              {colorCheck.valid
                ? `${colorCheck.contrastWithForeground}:1 WCAG AA ✓`
                : colorCheck.reason}
            </span>
          </div>
          <div className="mt-2.5 flex gap-2">
            {PRESETS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => setAccentColor(hex)}
                className="flex h-7 w-7 items-center justify-center rounded-full border border-black/15"
                style={{ backgroundColor: hex }}
              >
                {accentColor.toLowerCase() === hex && <Check className="h-3.5 w-3.5 text-white" />}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">
              Custom Footer Text
            </label>
            <input
              type="text"
              value={footerText}
              onChange={(e) => setFooterText(e.target.value)}
              maxLength={200}
              placeholder="Acme Studio Workspace"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">
              Support URL
            </label>
            <input
              type="url"
              value={supportUrl}
              onChange={(e) => setSupportUrl(e.target.value)}
              placeholder="https://support.yourdomain.com"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-2">
          <a
            href="/manifest.webmanifest"
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-medium text-[var(--accent)] hover:underline"
          >
            Inspect live /manifest.webmanifest →
          </a>
          <button
            type="submit"
            disabled={saving || !colorCheck.valid}
            className="rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Branding"}
          </button>
        </div>
      </form>

      {/* Logos & App Icon */}
      <section className="grid gap-4 sm:grid-cols-3">
        {(
          [
            {
              kind: "logo",
              title: "Light Logo",
              hint: "PNG/SVG/WebP (max 5 MB)",
              has: branding?.hasLogo,
              preview: `/api/branding/asset/logo?v=${branding?.updatedAt ?? 0}`,
            },
            {
              kind: "darkLogo",
              title: "Dark Logo",
              hint: "Shown on dark backgrounds",
              has: branding?.hasDarkLogo,
              preview: `/api/branding/asset/dark-logo?v=${branding?.updatedAt ?? 0}`,
            },
            {
              kind: "icon",
              title: "App Icon (PWA)",
              hint: "Auto-generates 192, 512, Apple, Favicon",
              has: true,
              preview: `/api/branding/asset/icon-192?v=${branding?.updatedAt ?? 0}`,
            },
          ] as const
        ).map((item) => (
          <div
            key={item.kind}
            className="flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
          >
            <div>
              <h2 className="text-sm font-semibold">{item.title}</h2>
              <p className="mt-0.5 text-xs text-[var(--fg-muted)]">{item.hint}</p>
              <div className="my-4 flex h-20 items-center justify-center rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2">
                {item.has ? (
                  <img
                    src={item.preview}
                    alt={item.title}
                    className="max-h-14 max-w-full object-contain"
                  />
                ) : (
                  <span className="text-xs text-[var(--fg-muted)]">Not uploaded</span>
                )}
              </div>
            </div>
            <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium hover:border-[var(--border-strong)]">
              <Upload className="h-3.5 w-3.5" />
              Upload Image
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => handleAssetUpload(item.kind, e.target.files?.[0] ?? null)}
              />
            </label>
          </div>
        ))}
      </section>
    </div>
  );
}
