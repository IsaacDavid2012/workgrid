"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Palette, ShieldCheck } from "lucide-react";
import { validateAccentColor } from "@/lib/color";
import type { BrandingPublic } from "@/modules/branding/service";

const PRESET_COLORS = ["#2563eb", "#0f766e", "#7c3aed", "#c2410c", "#be123c", "#1d4ed8"];

export function SetupWizard({ initialBranding }: { initialBranding: BrandingPublic }) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(1);
  const [appName, setAppName] = useState(initialBranding.appName);
  const [tagline, setTagline] = useState(initialBranding.tagline);
  const [accentColor, setAccentColor] = useState(initialBranding.accentColor);

  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const colorCheck = validateAccentColor(accentColor);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (password.length < 10) {
      setError("Password must be at least 10 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const res = await fetch("/api/v1/setup/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          displayName,
          password,
          timeZone: tz,
          branding: { appName, tagline, accentColor },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message || "Setup failed");
        return;
      }
      router.push("/settings/security");
      router.refresh();
    } catch {
      setError("Network error while completing setup");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] p-4">
      <div className="w-full max-w-lg rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-xl sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <div
            className="flex h-11 w-11 items-center justify-center rounded-xl text-lg font-bold shadow-sm"
            style={{ backgroundColor: accentColor, color: colorCheck.foreground }}
          >
            {(appName[0] || "W").toUpperCase()}
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Set up {appName || "WorkGrid"}</h1>
            <p className="text-xs text-[var(--fg-muted)]">
              First-run workspace configuration · Step {step} of 2
            </p>
          </div>
        </div>

        <div className="mb-6 flex gap-2">
          <button
            type="button"
            onClick={() => setStep(1)}
            className={`flex flex-1 items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition ${
              step === 1
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                : "border-[var(--border-subtle)] text-[var(--fg-muted)]"
            }`}
          >
            <Palette className="h-3.5 w-3.5" />
            1. Branding
          </button>
          <button
            type="button"
            onClick={() => colorCheck.valid && setStep(2)}
            className={`flex flex-1 items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition ${
              step === 2
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                : "border-[var(--border-subtle)] text-[var(--fg-muted)]"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            2. Admin Account
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3.5 py-2.5 text-sm text-[var(--danger)]">
            {error}
          </div>
        )}

        {step === 1 ? (
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">
                App Name
              </label>
              <input
                type="text"
                value={appName}
                onChange={(e) => setAppName(e.target.value)}
                maxLength={64}
                required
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

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">
                Accent Color (WCAG AA validated)
              </label>
              <div className="flex items-center gap-3">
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
                    ? `${colorCheck.contrastWithForeground}:1 AA ✓`
                    : colorCheck.reason}
                </span>
              </div>
              <div className="mt-2.5 flex gap-2">
                {PRESET_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setAccentColor(hex)}
                    aria-label={`Select color ${hex}`}
                    className="flex h-7 w-7 items-center justify-center rounded-full border border-black/15"
                    style={{ backgroundColor: hex }}
                  >
                    {accentColor.toLowerCase() === hex && <Check className="h-3.5 w-3.5 text-white" />}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              disabled={!appName.trim() || !colorCheck.valid}
              onClick={() => setStep(2)}
              className="mt-2 w-full rounded-lg px-4 py-2.5 text-sm font-medium transition disabled:opacity-50"
              style={{ backgroundColor: accentColor, color: colorCheck.foreground }}
            >
              Continue to Admin Account
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">
                Display Name
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                placeholder="Alex Rivera"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">
                Admin Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="admin@yourdomain.com"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">
                Password (min 10 characters)
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={10}
                autoComplete="new-password"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">
                Confirm Password
              </label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                minLength={10}
                autoComplete="new-password"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="rounded-lg border border-[var(--border-subtle)] px-4 py-2.5 text-sm font-medium text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 rounded-lg px-4 py-2.5 text-sm font-medium transition disabled:opacity-50"
                style={{ backgroundColor: accentColor, color: colorCheck.foreground }}
              >
                {submitting ? "Creating workspace..." : "Finish Setup"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
