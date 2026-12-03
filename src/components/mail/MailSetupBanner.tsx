"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, X } from "lucide-react";

interface SetupCheckSummary {
  hasOutboundKey: boolean;
  dnsVerified: boolean;
  outboundMode: string;
  domain: { hostname: string } | null;
}

const DISMISS_KEY = "wg_mail_setup_banner_dismissed";

export function MailSetupBanner() {
  const [status, setStatus] = useState<SetupCheckSummary | null>(null);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    try {
      if (localStorage.getItem(DISMISS_KEY) === "1") return;
    } catch {
      // ignore
    }
    setDismissed(false);

    let active = true;
    fetch("/api/v1/mail/setup-check")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: SetupCheckSummary | null) => {
        if (active && data) setStatus(data);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  if (dismissed || !status) return null;
  if (status.hasOutboundKey && status.dnsVerified) return null;

  function dismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // ignore
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--accent-soft)] px-4 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--accent)]">
          <AlertCircle className="h-3.5 w-3.5" />
          Finish Email Setup{status.domain ? ` (${status.domain.hostname})` : ""}:
        </span>
        <span className="inline-flex items-center gap-1 text-[var(--fg-primary)]">
          {status.hasOutboundKey ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-[var(--success)]" />
          ) : (
            <span className="h-2 w-2 rounded-full bg-[var(--danger)]" />
          )}
          {status.hasOutboundKey
            ? `Outbound (${status.outboundMode.toUpperCase()}) saved`
            : "Add Outbound API Key"}
        </span>
        <span className="inline-flex items-center gap-1 text-[var(--fg-primary)]">
          {status.dnsVerified ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-[var(--success)]" />
          ) : (
            <span className="h-2 w-2 rounded-full bg-amber-500" />
          )}
          {status.dnsVerified ? "DNS verified" : "Verify SPF / DKIM DNS"}
        </span>
      </div>

      <div className="flex items-center gap-2">
        {!status.hasOutboundKey && (
          <Link
            href="/admin/integrations"
            className="rounded-md bg-[var(--accent)] px-2.5 py-1 font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
          >
            Add API Key
          </Link>
        )}
        <Link
          href="/mail/settings"
          className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 font-medium text-[var(--fg-primary)] hover:bg-[var(--bg-elevated)]"
        >
          DNS &amp; Mail Settings
        </Link>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss setup banner"
          className="rounded p-1 text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
