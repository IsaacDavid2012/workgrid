"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Mail,
  Palette,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { validateAccentColor } from "@/lib/color";
import type { BrandingPublic } from "@/modules/branding/service";
import type { OutboundProviderMode } from "@/modules/integrations/service";

const PRESET_COLORS = ["#2563eb", "#0f766e", "#7c3aed", "#c2410c", "#be123c", "#1d4ed8"];

interface ProvisionedSummary {
  domain?: string;
  mailboxAddress?: string;
  bookingSlug?: string;
  inboundWebhookSecret?: string;
  vapidReady?: boolean;
  starterNoteId?: string;
}

export function SetupWizard({ initialBranding }: { initialBranding: BrandingPublic }) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Account
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // Step 2: API Keys & Branding
  const [appName, setAppName] = useState(initialBranding.appName);
  const [tagline, setTagline] = useState(initialBranding.tagline);
  const [accentColor, setAccentColor] = useState(initialBranding.accentColor);

  const [outboundMode, setOutboundMode] = useState<OutboundProviderMode>("resend");
  const [resendApiKey, setResendApiKey] = useState("");
  const [smtpUrl, setSmtpUrl] = useState("");
  const [sesRegion, setSesRegion] = useState("us-east-1");
  const [sesAccessKeyId, setSesAccessKeyId] = useState("");
  const [sesSecretAccessKey, setSesSecretAccessKey] = useState("");
  const [inboundWebhookSecret, setInboundWebhookSecret] = useState("");

  const [aiApiKey, setAiApiKey] = useState("");
  const [aiApiUrl, setAiApiUrl] = useState("https://api.openai.com/v1/chat/completions");
  const [aiModel, setAiModel] = useState("gpt-4o-mini");

  const [showBranding, setShowBranding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [provisioned, setProvisioned] = useState<ProvisionedSummary | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  const colorCheck = validateAccentColor(accentColor);
  const inferredDomain = email.includes("@") ? email.split("@")[1]?.trim() || "" : "";

  function handleNextToKeys(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!displayName.trim()) {
      setError("Display name is required.");
      return;
    }
    if (!email.includes("@")) {
      setError("Please enter a valid admin email address.");
      return;
    }
    if (password.length < 10) {
      setError("Password must be at least 10 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setStep(2);
  }

  async function handleFinishSetup(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!appName.trim() || !colorCheck.valid) {
      setError("Please check your branding app name and accent color.");
      return;
    }

    setSubmitting(true);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const effectiveOutbound: OutboundProviderMode =
        outboundMode === "resend" && !resendApiKey.trim()
          ? "none"
          : outboundMode === "smtp" && !smtpUrl.trim()
            ? "none"
            : outboundMode === "ses" && (!sesAccessKeyId.trim() || !sesSecretAccessKey.trim())
              ? "none"
              : outboundMode;

      const res = await fetch("/api/v1/setup/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          displayName,
          password,
          timeZone: tz,
          branding: { appName, tagline, accentColor },
          autoProvision: true,
          integrations: {
            outboundMode: effectiveOutbound,
            resendApiKey: resendApiKey.trim() || undefined,
            smtpUrl: smtpUrl.trim() || undefined,
            sesRegion: sesRegion.trim() || undefined,
            sesAccessKeyId: sesAccessKeyId.trim() || undefined,
            sesSecretAccessKey: sesSecretAccessKey.trim() || undefined,
            inboundWebhookSecret: inboundWebhookSecret.trim() || undefined,
            aiApiKey: aiApiKey.trim() || undefined,
            aiApiUrl: aiApiKey.trim() ? aiApiUrl.trim() || undefined : undefined,
            aiModel: aiApiKey.trim() ? aiModel.trim() || undefined : undefined,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message || "Setup failed");
        return;
      }
      setProvisioned(data.provisioned || {});
      setStep(3);
    } catch {
      setError("Network error while completing setup");
    } finally {
      setSubmitting(false);
    }
  }

  async function copyWebhookSecret() {
    if (!provisioned?.inboundWebhookSecret) return;
    try {
      await navigator.clipboard.writeText(provisioned.inboundWebhookSecret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      // ignore on non-HTTPS origins
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] p-4">
      <div className="w-full max-w-xl rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-xl sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <div
            className="flex h-11 w-11 items-center justify-center rounded-xl text-lg font-bold shadow-sm"
            style={{ backgroundColor: accentColor, color: colorCheck.foreground }}
          >
            {(appName[0] || "W").toUpperCase()}
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">
              Set up {appName || "WorkGrid"}
            </h1>
            <p className="text-xs text-[var(--fg-muted)]">
              Create your account, add your API keys, and auto-configure everything · Step {step} of 3
            </p>
          </div>
        </div>

        {/* Step Indicator */}
        <div className="mb-6 grid grid-cols-3 gap-2">
          {[
            { num: 1 as const, label: "1. Account", icon: ShieldCheck },
            { num: 2 as const, label: "2. API Keys", icon: KeyRound },
            { num: 3 as const, label: "3. Ready", icon: CheckCircle2 },
          ].map((s) => {
            const Icon = s.icon;
            const active = step === s.num;
            const completed = step > s.num;
            return (
              <div
                key={s.num}
                className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition ${
                  active
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : completed
                      ? "border-[var(--success)]/40 bg-[var(--success-soft)] text-[var(--success)]"
                      : "border-[var(--border-subtle)] text-[var(--fg-muted)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{s.label}</span>
              </div>
            );
          })}
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3.5 py-2.5 text-sm text-[var(--danger)]">
            {error}
          </div>
        )}

        {/* STEP 1: ADMIN ACCOUNT */}
        {step === 1 && (
          <form onSubmit={handleNextToKeys} className="space-y-4">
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
                Admin Email (also auto-creates your primary domain & mailbox)
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="you@yourdomain.com"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
              {inferredDomain && (
                <p className="mt-1 text-[11px] text-[var(--fg-muted)]">
                  Auto-setup will provision domain <code className="font-mono">{inferredDomain}</code> and mailbox{" "}
                  <code className="font-mono">{email.trim().toLowerCase()}</code>.
                </p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">
                  Password (min 10 chars)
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
            </div>

            <button
              type="submit"
              className="mt-2 w-full rounded-lg px-4 py-2.5 text-sm font-medium transition"
              style={{ backgroundColor: accentColor, color: colorCheck.foreground }}
            >
              Continue to API Keys & Auto-Setup
            </button>
          </form>
        )}

        {/* STEP 2: API KEYS & BRANDING */}
        {step === 2 && (
          <form onSubmit={handleFinishSetup} className="space-y-5">
            <p className="text-xs leading-relaxed text-[var(--fg-muted)]">
              Paste any API keys you have now—they are encrypted with AES-256-GCM in your database
              and work immediately. Leave anything blank to skip and configure later under{" "}
              <span className="font-medium text-[var(--fg-primary)]">Admin → Integrations</span>.
            </p>

            {/* Outbound Mail */}
            <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-xs font-semibold">
                  <Mail className="h-4 w-4 text-[var(--accent)]" />
                  Outbound Mail Provider
                </span>
                <div className="flex gap-1 text-[11px]">
                  {(["resend", "smtp", "ses", "none"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setOutboundMode(m)}
                      className={`rounded-md px-2 py-1 font-medium uppercase transition ${
                        outboundMode === m
                          ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                          : "bg-[var(--bg-surface)] text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
                      }`}
                    >
                      {m === "none" ? "Skip" : m}
                    </button>
                  ))}
                </div>
              </div>

              {outboundMode === "resend" && (
                <div>
                  <label className="mb-1 block text-xs text-[var(--fg-muted)]">
                    Resend API Key
                  </label>
                  <input
                    type="password"
                    value={resendApiKey}
                    onChange={(e) => setResendApiKey(e.target.value)}
                    placeholder="re_xxxxxxxxxxxxxxxxxxxxxxxxx"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs"
                  />
                </div>
              )}

              {outboundMode === "smtp" && (
                <div>
                  <label className="mb-1 block text-xs text-[var(--fg-muted)]">
                    SMTP Connection URL
                  </label>
                  <input
                    type="password"
                    value={smtpUrl}
                    onChange={(e) => setSmtpUrl(e.target.value)}
                    placeholder="smtps://user:pass@smtp.provider.com:465"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs"
                  />
                </div>
              )}

              {outboundMode === "ses" && (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs text-[var(--fg-muted)]">AWS Region</label>
                    <input
                      type="text"
                      value={sesRegion}
                      onChange={(e) => setSesRegion(e.target.value)}
                      placeholder="us-east-1"
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--fg-muted)]">
                      Access Key ID
                    </label>
                    <input
                      type="text"
                      value={sesAccessKeyId}
                      onChange={(e) => setSesAccessKeyId(e.target.value)}
                      placeholder="AKIA..."
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--fg-muted)]">
                      Secret Access Key
                    </label>
                    <input
                      type="password"
                      value={sesSecretAccessKey}
                      onChange={(e) => setSesSecretAccessKey(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs text-[var(--fg-muted)]">
                  Inbound Email Webhook Secret (leave blank to auto-generate)
                </label>
                <input
                  type="text"
                  value={inboundWebhookSecret}
                  onChange={(e) => setInboundWebhookSecret(e.target.value)}
                  placeholder="Auto-generated for Cloudflare Email Worker"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>

            {/* Optional BYOK AI */}
            <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
              <span className="flex items-center gap-2 text-xs font-semibold">
                <Sparkles className="h-4 w-4 text-[var(--accent)]" />
                BYOK AI Assistant (Optional)
              </span>
              <div>
                <label className="mb-1 block text-xs text-[var(--fg-muted)]">
                  OpenAI-Compatible API Key
                </label>
                <input
                  type="password"
                  value={aiApiKey}
                  onChange={(e) => setAiApiKey(e.target.value)}
                  placeholder="sk-..."
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs"
                />
              </div>
              {aiApiKey.trim().length > 0 && (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs text-[var(--fg-muted)]">API URL</label>
                    <input
                      type="url"
                      value={aiApiUrl}
                      onChange={(e) => setAiApiUrl(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--fg-muted)]">Model</label>
                    <input
                      type="text"
                      value={aiModel}
                      onChange={(e) => setAiModel(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Collapsible Branding */}
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
              <button
                type="button"
                onClick={() => setShowBranding((v) => !v)}
                className="flex w-full items-center justify-between text-xs font-semibold"
              >
                <span className="flex items-center gap-2">
                  <Palette className="h-4 w-4 text-[var(--accent)]" />
                  White-Label Branding ({appName || "WorkGrid"})
                </span>
                <span className="text-[var(--fg-muted)]">
                  {showBranding ? "Hide" : "Customize"}
                </span>
              </button>

              {showBranding && (
                <div className="mt-3 space-y-3 border-t border-[var(--border-subtle)] pt-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs text-[var(--fg-muted)]">App Name</label>
                      <input
                        type="text"
                        value={appName}
                        onChange={(e) => setAppName(e.target.value)}
                        maxLength={64}
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--fg-muted)]">Tagline</label>
                      <input
                        type="text"
                        value={tagline}
                        onChange={(e) => setTagline(e.target.value)}
                        maxLength={160}
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {PRESET_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setAccentColor(hex)}
                        aria-label={`Select color ${hex}`}
                        className="flex h-6 w-6 items-center justify-center rounded-full border border-black/15"
                        style={{ backgroundColor: hex }}
                      >
                        {accentColor.toLowerCase() === hex && (
                          <Check className="h-3 w-3 text-white" />
                        )}
                      </button>
                    ))}
                    <input
                      type="text"
                      value={accentColor}
                      onChange={(e) => setAccentColor(e.target.value)}
                      className="w-24 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-xs"
                    />
                    <span
                      className={`text-xs ${
                        colorCheck.valid ? "text-[var(--success)]" : "text-[var(--danger)]"
                      }`}
                    >
                      {colorCheck.valid ? "AA ✓" : colorCheck.reason}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="flex gap-2 pt-1">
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
                {submitting ? "Auto-configuring workspace..." : "Auto-Setup Workspace"}
              </button>
            </div>
          </form>
        )}

        {/* STEP 3: AUTO-SETUP COMPLETE */}
        {step === 3 && (
          <div className="space-y-5">
            <div className="rounded-xl border border-[var(--success)]/30 bg-[var(--success-soft)] p-4">
              <p className="text-sm font-semibold text-[var(--success)]">
                Your workspace is ready!
              </p>
              <p className="mt-1 text-xs text-[var(--fg-primary)]">
                Admin account, encrypted API keys, mail domain, booking page, and push
                notifications were all configured automatically.
              </p>
            </div>

            <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs">
              {provisioned?.mailboxAddress && (
                <div className="flex items-center justify-between px-4 py-3">
                  <span className="text-[var(--fg-muted)]">Primary Mailbox</span>
                  <code className="font-mono font-medium">{provisioned.mailboxAddress}</code>
                </div>
              )}
              {provisioned?.bookingSlug && (
                <div className="flex items-center justify-between px-4 py-3">
                  <span className="text-[var(--fg-muted)]">Public Booking Page</span>
                  <code className="font-mono font-medium">/book/{provisioned.bookingSlug}</code>
                </div>
              )}
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-[var(--fg-muted)]">Web Push & Digest</span>
                <span className="font-medium text-[var(--success)]">
                  VAPID ready · 8:00 AM digest enabled
                </span>
              </div>
              {provisioned?.inboundWebhookSecret && (
                <div className="space-y-1.5 px-4 py-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--fg-muted)]">
                      Inbound Webhook Secret (for Cloudflare Worker)
                    </span>
                    <button
                      type="button"
                      onClick={copyWebhookSecret}
                      className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium hover:text-[var(--fg-primary)]"
                    >
                      {copiedSecret ? (
                        <>
                          <Check className="h-3 w-3 text-[var(--success)]" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                  <code className="block break-all rounded bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-[11px]">
                    {provisioned.inboundWebhookSecret}
                  </code>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  router.push("/mail");
                  router.refresh();
                }}
                className="flex-1 rounded-lg px-4 py-2.5 text-sm font-medium transition"
                style={{ backgroundColor: accentColor, color: colorCheck.foreground }}
              >
                Launch Workspace
              </button>
              <button
                type="button"
                onClick={() => {
                  router.push("/settings/security");
                  router.refresh();
                }}
                className="rounded-lg border border-[var(--border-subtle)] px-4 py-2.5 text-sm font-medium text-[var(--fg-primary)] hover:bg-[var(--bg-elevated)]"
              >
                Add Passkey / 2FA
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
