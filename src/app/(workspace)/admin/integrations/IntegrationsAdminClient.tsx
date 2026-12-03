"use client";

import { useState } from "react";
import { Check, Copy, KeyRound, Mail, RefreshCw, Sparkles } from "lucide-react";
import type {
  OutboundProviderMode,
  PublicIntegrationStatus,
} from "@/modules/integrations/service";

export function IntegrationsAdminClient({
  initialStatus,
}: {
  initialStatus: PublicIntegrationStatus;
}) {
  const [status, setStatus] = useState<PublicIntegrationStatus>(initialStatus);
  const [outboundMode, setOutboundMode] = useState<OutboundProviderMode>(
    initialStatus.outboundMode,
  );
  const [resendApiKey, setResendApiKey] = useState("");
  const [smtpUrl, setSmtpUrl] = useState("");
  const [sesRegion, setSesRegion] = useState(initialStatus.sesRegion || "us-east-1");
  const [sesAccessKeyId, setSesAccessKeyId] = useState("");
  const [sesSecretAccessKey, setSesSecretAccessKey] = useState("");
  const [inboundWebhookSecret, setInboundWebhookSecret] = useState("");
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [aiApiKey, setAiApiKey] = useState("");
  const [aiApiUrl, setAiApiUrl] = useState(initialStatus.aiApiUrl);
  const [aiModel, setAiModel] = useState(initialStatus.aiModel);

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function savePatch(payload: Record<string, unknown>, successText: string) {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/admin/integrations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message || "Failed to save API keys");
        return;
      }
      setStatus(data.integrations);
      if (data.generatedInboundSecret) {
        setRevealedSecret(data.generatedInboundSecret);
      }
      setMessage(successText);
      // Clear secret inputs after saving
      setResendApiKey("");
      setSmtpUrl("");
      setSesAccessKeyId("");
      setSesSecretAccessKey("");
      setInboundWebhookSecret("");
      setAiApiKey("");
    } catch {
      setError("Network error while saving settings");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveAll(e: React.FormEvent) {
    e.preventDefault();
    const payload: Record<string, unknown> = {
      outboundMode,
      aiApiUrl: aiApiUrl.trim(),
      aiModel: aiModel.trim(),
    };
    if (resendApiKey.trim()) payload.resendApiKey = resendApiKey.trim();
    if (smtpUrl.trim()) payload.smtpUrl = smtpUrl.trim();
    if (sesRegion.trim()) payload.sesRegion = sesRegion.trim();
    if (sesAccessKeyId.trim()) payload.sesAccessKeyId = sesAccessKeyId.trim();
    if (sesSecretAccessKey.trim()) payload.sesSecretAccessKey = sesSecretAccessKey.trim();
    if (inboundWebhookSecret.trim()) payload.inboundWebhookSecret = inboundWebhookSecret.trim();
    if (aiApiKey.trim()) payload.aiApiKey = aiApiKey.trim();

    await savePatch(payload, "API keys encrypted and saved. Changes are live immediately.");
  }

  async function copyRevealed() {
    if (!revealedSecret) return;
    try {
      await navigator.clipboard.writeText(revealedSecret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 sm:p-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
          <KeyRound className="h-5 w-5 text-[var(--accent)]" />
          Integrations & API Keys
        </h1>
        <p className="mt-1 text-sm text-[var(--fg-muted)]">
          All secrets are encrypted with AES-256-GCM in SQLite and take effect immediately—no
          container restart required.
        </p>
      </div>

      {message && (
        <div className="rounded-lg border border-[var(--success)]/30 bg-[var(--success-soft)] px-4 py-2.5 text-sm text-[var(--success)]">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-4 py-2.5 text-sm text-[var(--danger)]">
          {error}
        </div>
      )}

      <form onSubmit={handleSaveAll} className="space-y-6">
        {/* Outbound Mail */}
        <section className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Mail className="h-4 w-4 text-[var(--accent)]" />
              Outbound Mail Provider
            </h2>
            <div className="flex gap-1 text-xs">
              {(["resend", "smtp", "ses", "none"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setOutboundMode(m)}
                  className={`rounded-md px-2.5 py-1 font-medium uppercase transition ${
                    outboundMode === m
                      ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                      : "bg-[var(--bg-canvas)] text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {outboundMode === "resend" && (
            <div>
              <label className="mb-1 flex items-center justify-between text-xs text-[var(--fg-muted)]">
                <span>Resend API Key</span>
                <span className="font-mono">
                  {status.hasResendApiKey ? "Configured ✓" : "Not set"}
                </span>
              </label>
              <input
                type="password"
                value={resendApiKey}
                onChange={(e) => setResendApiKey(e.target.value)}
                placeholder={
                  status.hasResendApiKey
                    ? "Leave blank to keep existing key"
                    : "re_xxxxxxxxxxxxxxxxxxxxxxxxx"
                }
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs"
              />
            </div>
          )}

          {outboundMode === "smtp" && (
            <div>
              <label className="mb-1 flex items-center justify-between text-xs text-[var(--fg-muted)]">
                <span>SMTP URL</span>
                <span className="font-mono">
                  {status.hasSmtpUrl ? "Configured ✓" : "Not set"}
                </span>
              </label>
              <input
                type="password"
                value={smtpUrl}
                onChange={(e) => setSmtpUrl(e.target.value)}
                placeholder={
                  status.hasSmtpUrl
                    ? "Leave blank to keep existing SMTP URL"
                    : "smtps://user:pass@smtp.provider.com:465"
                }
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs"
              />
            </div>
          )}

          {outboundMode === "ses" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 flex items-center justify-between text-xs text-[var(--fg-muted)]">
                  <span>AWS SES Region</span>
                  <span className="font-mono">
                    {status.hasSesCredentials ? "Configured ✓" : "Not set"}
                  </span>
                </label>
                <input
                  type="text"
                  value={sesRegion}
                  onChange={(e) => setSesRegion(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--fg-muted)]">Access Key ID</label>
                <input
                  type="text"
                  value={sesAccessKeyId}
                  onChange={(e) => setSesAccessKeyId(e.target.value)}
                  placeholder={status.hasSesCredentials ? "Leave blank to keep" : "AKIA..."}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs"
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
                  placeholder={status.hasSesCredentials ? "Leave blank to keep" : "••••••••"}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>
          )}

          {/* Inbound Webhook Secret */}
          <div className="border-t border-[var(--border-subtle)] pt-4">
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--fg-muted)]">
                Inbound Mail Webhook Secret (Cloudflare Worker)
              </span>
              <span className="font-mono text-[var(--fg-muted)]">
                {status.hasInboundWebhookSecret
                  ? status.inboundWebhookSecretPreview
                  : "Not configured"}
              </span>
            </div>
            <div className="flex gap-2">
              <input
                type="password"
                value={inboundWebhookSecret}
                onChange={(e) => setInboundWebhookSecret(e.target.value)}
                placeholder="Paste custom secret or click Regenerate"
                className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs"
              />
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  savePatch(
                    { regenerateInboundSecret: true },
                    "Generated a new Inbound Webhook Secret. Copy it into your Cloudflare Worker.",
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-medium hover:border-[var(--border-strong)]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Regenerate
              </button>
            </div>
            {revealedSecret && (
              <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-2 font-mono text-xs">
                <code className="break-all">{revealedSecret}</code>
                <button
                  type="button"
                  onClick={copyRevealed}
                  className="inline-flex shrink-0 items-center gap-1 rounded bg-[var(--bg-surface)] px-2 py-1 font-sans text-xs font-medium"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-[var(--success)]" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            )}
          </div>
        </section>

        {/* BYOK AI */}
        <section className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Sparkles className="h-4 w-4 text-[var(--accent)]" />
              BYOK AI Assistant
            </h2>
            <span className="font-mono text-xs text-[var(--fg-muted)]">
              {status.hasAiApiKey ? "Configured ✓" : "Disabled"}
            </span>
          </div>

          <div>
            <label className="mb-1 block text-xs text-[var(--fg-muted)]">API Key</label>
            <input
              type="password"
              value={aiApiKey}
              onChange={(e) => setAiApiKey(e.target.value)}
              placeholder={status.hasAiApiKey ? "Leave blank to keep existing key" : "sk-..."}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-[var(--fg-muted)]">
                OpenAI-Compatible Endpoint URL
              </label>
              <input
                type="url"
                value={aiApiUrl}
                onChange={(e) => setAiApiUrl(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--fg-muted)]">Model</label>
              <input
                type="text"
                value={aiModel}
                onChange={(e) => setAiModel(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>
        </section>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save API Keys"}
          </button>
        </div>
      </form>
    </div>
  );
}
