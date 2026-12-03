"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  KeyRound,
  Mail,
  Palette,
  RefreshCw,
  Send,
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

interface ProviderDnsRecord {
  record: string;
  name: string;
  type: "TXT" | "MX" | "CNAME";
  value: string;
  priority?: number;
  status: string;
}

interface MailSetupCheckResponse {
  domain: { id: string; hostname: string; sendingMode: string; receivingMode: string } | null;
  mailboxAddress: string | null;
  outboundMode: string;
  hasOutboundKey: boolean;
  dnsVerified: boolean;
  resend: {
    configured: boolean;
    domainId?: string;
    status?: string;
    records: ProviderDnsRecord[];
    error?: string;
  } | null;
  inbound: {
    webhookUrl: string;
    hasSecret: boolean;
    secretPreview: string;
  };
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

  // Step 3: Live Email DNS, Cloudflare Auto-DNS & Test Send
  const [provisioned, setProvisioned] = useState<ProvisionedSummary | null>(null);
  const [mailCheck, setMailCheck] = useState<MailSetupCheckResponse | null>(null);
  const [checkingDns, setCheckingDns] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [cfToken, setCfToken] = useState("");
  const [cfRunning, setCfRunning] = useState(false);
  const [cfMessage, setCfMessage] = useState<string | null>(null);

  const [testTo, setTestTo] = useState("");
  const [testSending, setTestSending] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  const colorCheck = validateAccentColor(accentColor);
  const inferredDomain = email.includes("@") ? email.split("@")[1]?.trim() || "" : "";

  async function copyValue(key: string, val: string) {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard API may be blocked on HTTP LAN origins
    }
  }

  async function runMailSetupCheck(triggerVerify = false) {
    setCheckingDns(true);
    try {
      const res = await fetch("/api/v1/mail/setup-check", {
        method: triggerVerify ? "POST" : "GET",
        headers: triggerVerify ? { "Content-Type": "application/json" } : undefined,
        body: triggerVerify ? JSON.stringify({ triggerVerify: true }) : undefined,
      });
      if (res.ok) {
        const data = (await res.json()) as MailSetupCheckResponse;
        setMailCheck(data);
      }
    } catch {
      // ignore transient check failure
    } finally {
      setCheckingDns(false);
    }
  }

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
      // Immediately fetch live Resend DNS records & verification status
      void runMailSetupCheck(false);
    } catch {
      setError("Network error while completing setup");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCloudflareAutoDns() {
    if (!cfToken.trim() || !mailCheck?.resend?.records?.length) return;
    setCfRunning(true);
    setCfMessage(null);
    setError(null);
    try {
      const res = await fetch("/api/v1/mail/cloudflare-auto-dns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          apiToken: cfToken.trim(),
          hostname: mailCheck.domain?.hostname,
          records: mailCheck.resend.records.map((r) => ({
            type: r.type,
            name: r.name,
            value: r.value,
            priority: r.priority,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message || "Cloudflare auto-DNS failed");
        return;
      }
      setCfMessage(
        `Done! Added ${data.created} and verified ${data.updated} DNS record(s) in Cloudflare zone ${data.zoneName}.`,
      );
      setCfToken("");
      // Trigger live Resend verification right away
      await runMailSetupCheck(true);
    } catch {
      setError("Network error contacting Cloudflare auto-DNS");
    } finally {
      setCfRunning(false);
    }
  }

  async function handleTestSend(e: React.FormEvent) {
    e.preventDefault();
    if (!testTo.trim()) return;
    setTestSending(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/v1/mail/test-send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: testTo.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTestResult({
          ok: false,
          text: data?.error?.message || "Test email failed",
        });
        return;
      }
      setTestResult({
        ok: true,
        text: `Sent via ${data.provider}! Check ${data.to} (from ${data.from}).`,
      });
    } catch {
      setTestResult({ ok: false, text: "Network error sending test email." });
    } finally {
      setTestSending(false);
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] p-4">
      <div
        className={`w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-xl sm:p-8 ${
          step === 3 ? "max-w-2xl" : "max-w-xl"
        }`}
      >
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
              Create your account, connect your keys &amp; verify email · Step {step} of 3
            </p>
          </div>
        </div>

        {/* Step Indicator */}
        <div className="mb-6 grid grid-cols-3 gap-2">
          {[
            { num: 1 as const, label: "1. Account", icon: ShieldCheck },
            { num: 2 as const, label: "2. API Keys", icon: KeyRound },
            { num: 3 as const, label: "3. Connect & Test", icon: CheckCircle2 },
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
                Admin Email (also auto-creates your primary domain &amp; mailbox)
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
                  Auto-setup will provision domain <code className="font-mono">{inferredDomain}</code>{" "}
                  and mailbox <code className="font-mono">{email.trim().toLowerCase()}</code>.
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
              Continue to API Keys &amp; Auto-Setup
            </button>
          </form>
        )}

        {/* STEP 2: API KEYS & BRANDING */}
        {step === 2 && (
          <form onSubmit={handleFinishSetup} className="space-y-5">
            <p className="text-xs leading-relaxed text-[var(--fg-muted)]">
              Paste your API keys now—they are encrypted with AES-256-GCM in SQLite and take effect
              immediately. On the next screen, WorkGrid will fetch your DNS records and let you send
              a live test email.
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
                    Resend API Key (recommended — 3,000 free emails/mo)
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

        {/* STEP 3: CONNECT & VERIFY EMAIL BEFORE LAUNCH */}
        {step === 3 && (
          <div className="space-y-5">
            <div className="rounded-xl border border-[var(--success)]/30 bg-[var(--success-soft)] p-3.5">
              <p className="text-sm font-semibold text-[var(--success)]">
                Workspace provisioned — finish email DNS below so sending &amp; receiving work right away!
              </p>
              <p className="mt-1 text-xs text-[var(--fg-primary)]">
                Mailbox <code className="font-mono">{provisioned?.mailboxAddress || email}</code>,
                booking page <code className="font-mono">/book/{provisioned?.bookingSlug || "30min"}</code>,
                and Web Push (8:00 AM digest) are ready.
              </p>
            </div>

            {/* 1. Outbound DNS Records (Auto-fetched from Resend) */}
            <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-xs font-semibold">
                  <Mail className="h-4 w-4 text-[var(--accent)]" />
                  1. Sending Email DNS ({provisioned?.domain || inferredDomain || "domain"})
                </span>
                <button
                  type="button"
                  disabled={checkingDns}
                  onClick={() => runMailSetupCheck(true)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium hover:border-[var(--border-strong)] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${checkingDns ? "animate-spin" : ""}`} />
                  {checkingDns ? "Checking..." : "Check & Verify DNS"}
                </button>
              </div>

              {mailCheck?.resend?.error && (
                <p className="rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
                  {mailCheck.resend.error}
                </p>
              )}

              {mailCheck?.resend?.records && mailCheck.resend.records.length > 0 ? (
                <>
                  <p className="text-xs text-[var(--fg-muted)]">
                    Add these exact records to your domain DNS (Hostinger, Cloudflare, Namecheap), or
                    use 1-click Cloudflare Auto-DNS below:
                  </p>
                  <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                    <table className="w-full text-left text-[11px]">
                      <thead>
                        <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--fg-muted)]">
                          <th className="px-2.5 py-1.5">Type</th>
                          <th className="px-2.5 py-1.5">Name</th>
                          <th className="px-2.5 py-1.5">Value</th>
                          <th className="px-2.5 py-1.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {mailCheck.resend.records.map((r, i) => (
                          <tr key={`${r.type}-${r.name}-${i}`}>
                            <td className="px-2.5 py-2 font-mono font-semibold">{r.type}</td>
                            <td className="px-2.5 py-2 font-mono">
                              <button
                                type="button"
                                onClick={() => copyValue(`name-${i}`, r.name)}
                                className="inline-flex items-center gap-1 text-left hover:text-[var(--accent)]"
                                title="Copy Name"
                              >
                                <span className="max-w-[130px] truncate">{r.name}</span>
                                {copiedKey === `name-${i}` ? (
                                  <Check className="h-3 w-3 text-[var(--success)]" />
                                ) : (
                                  <Copy className="h-3 w-3 opacity-60" />
                                )}
                              </button>
                            </td>
                            <td className="px-2.5 py-2 font-mono">
                              <button
                                type="button"
                                onClick={() => copyValue(`val-${i}`, r.value)}
                                className="inline-flex items-center gap-1 text-left hover:text-[var(--accent)]"
                                title="Copy Value"
                              >
                                <span className="max-w-[180px] truncate">{r.value}</span>
                                {copiedKey === `val-${i}` ? (
                                  <Check className="h-3 w-3 text-[var(--success)]" />
                                ) : (
                                  <Copy className="h-3 w-3 opacity-60" />
                                )}
                              </button>
                            </td>
                            <td className="px-2.5 py-2">
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                                  r.status === "verified"
                                    ? "bg-[var(--success-soft)] text-[var(--success)]"
                                    : "bg-[var(--bg-elevated)] text-[var(--fg-muted)]"
                                }`}
                              >
                                {r.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Optional 1-Click Cloudflare Auto-DNS */}
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                    <p className="flex items-center gap-1.5 text-xs font-medium">
                      <Cloud className="h-3.5 w-3.5 text-[var(--accent)]" />
                      Using Cloudflare DNS? Auto-add all records in 1 click:
                    </p>
                    <div className="mt-2 flex gap-2">
                      <input
                        type="password"
                        value={cfToken}
                        onChange={(e) => setCfToken(e.target.value)}
                        placeholder="Cloudflare API Token (Zone:DNS:Edit)"
                        className="flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 font-mono text-xs"
                      />
                      <button
                        type="button"
                        disabled={!cfToken.trim() || cfRunning}
                        onClick={handleCloudflareAutoDns}
                        className="rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)] disabled:opacity-50"
                      >
                        {cfRunning ? "Adding..." : "Auto-Add DNS"}
                      </button>
                    </div>
                    {cfMessage && (
                      <p className="mt-1.5 text-xs text-[var(--success)]">{cfMessage}</p>
                    )}
                  </div>
                </>
              ) : (
                <p className="text-xs text-[var(--fg-muted)]">
                  {mailCheck?.hasOutboundKey
                    ? `Outbound provider (${mailCheck.outboundMode.toUpperCase()}) is configured. Send a test email below to verify.`
                    : "No outbound API key entered yet. You can add Resend, SMTP, or AWS SES anytime under Admin → Integrations."}
                </p>
              )}
            </div>

            {/* 2. Inbound Email Setup */}
            <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-xs">
              <p className="font-semibold">
                2. Receiving Emails (Cloudflare Email Routing — Free)
              </p>
              <p className="text-[var(--fg-muted)]">
                Point your domain&apos;s Cloudflare Email Routing Worker to this webhook URL &amp; secret
                so incoming mail lands directly in your WorkGrid inbox:
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                  <div className="flex items-center justify-between text-[11px] text-[var(--fg-muted)]">
                    <span>INBOUND_WEBHOOK_URL</span>
                    <button
                      type="button"
                      onClick={() =>
                        copyValue(
                          "wb-url",
                          mailCheck?.inbound.webhookUrl || `${window.location.origin}/api/inbound`,
                        )
                      }
                      className="inline-flex items-center gap-1 hover:text-[var(--fg-primary)]"
                    >
                      {copiedKey === "wb-url" ? <Check className="h-3 w-3 text-[var(--success)]" /> : <Copy className="h-3 w-3" />}
                      Copy
                    </button>
                  </div>
                  <code className="mt-1 block truncate font-mono text-[11px]">
                    {mailCheck?.inbound.webhookUrl || `${typeof window !== "undefined" ? window.location.origin : ""}/api/inbound`}
                  </code>
                </div>
                {provisioned?.inboundWebhookSecret && (
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                    <div className="flex items-center justify-between text-[11px] text-[var(--fg-muted)]">
                      <span>INBOUND_WEBHOOK_SECRET</span>
                      <button
                        type="button"
                        onClick={() =>
                          copyValue("wb-sec", provisioned.inboundWebhookSecret || "")
                        }
                        className="inline-flex items-center gap-1 hover:text-[var(--fg-primary)]"
                      >
                        {copiedKey === "wb-sec" ? <Check className="h-3 w-3 text-[var(--success)]" /> : <Copy className="h-3 w-3" />}
                        Copy
                      </button>
                    </div>
                    <code className="mt-1 block truncate font-mono text-[11px]">
                      {provisioned.inboundWebhookSecret}
                    </code>
                  </div>
                )}
              </div>
            </div>

            {/* 3. Live Send Test Email */}
            <form
              onSubmit={handleTestSend}
              className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
            >
              <p className="flex items-center gap-1.5 text-xs font-semibold">
                <Send className="h-3.5 w-3.5 text-[var(--accent)]" />
                3. Send a Live Test Email
              </p>
              <div className="flex gap-2">
                <input
                  type="email"
                  value={testTo}
                  onChange={(e) => setTestTo(e.target.value)}
                  placeholder="your-personal@gmail.com"
                  required
                  className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={testSending || !testTo.trim()}
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                >
                  {testSending ? "Sending..." : "Send Test"}
                </button>
              </div>
              {testResult && (
                <p
                  className={`text-xs ${
                    testResult.ok ? "text-[var(--success)]" : "text-[var(--danger)]"
                  }`}
                >
                  {testResult.text}
                </p>
              )}
            </form>

            <div className="flex flex-wrap gap-2 pt-1">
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
