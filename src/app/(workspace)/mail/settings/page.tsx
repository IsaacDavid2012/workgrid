"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Globe,
  Mail,
  Shield,
  Sparkles,
  Trash2,
} from "lucide-react";

interface DomainItem {
  id: string;
  hostname: string;
  status: string;
  receivingMode: string;
  sendingMode: string;
  dkimSelector: string;
}

interface DnsCheck {
  recordType: "MX" | "SPF" | "DKIM" | "DMARC";
  host: string;
  status: "pass" | "warn" | "fail";
  found: string[];
  recommended: string;
  detail: string;
}

interface MailboxItem {
  id: string;
  domainId: string;
  address: string;
  displayName: string;
}

interface AliasItem {
  id: string;
  address: string;
  label: string;
  isMasked: boolean;
  enabled: boolean;
}

interface RuleItem {
  id: string;
  scope: string;
  name: string;
  enabled: boolean;
  priority: number;
  matchField: string;
  matchOperator: string;
  matchValue: string;
  action: string;
  forwardTo: string | null;
  matchCount: number;
}

export default function MailSettingsPage() {
  const [domains, setDomains] = useState<DomainItem[]>([]);
  const [mailboxes, setMailboxes] = useState<MailboxItem[]>([]);
  const [aliases, setAliases] = useState<AliasItem[]>([]);
  const [rules, setRules] = useState<RuleItem[]>([]);
  const [dnsHealth, setDnsHealth] = useState<Record<string, DnsCheck[]>>({});
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Forms
  const [newHostname, setNewHostname] = useState("");
  const [receivingMode, setReceivingMode] = useState<"relay" | "smtp">("relay");
  const [sendingMode, setSendingMode] = useState<"smtp" | "resend" | "ses">("smtp");

  const [mbxDomainId, setMbxDomainId] = useState("");
  const [mbxLocalPart, setMbxLocalPart] = useState("");
  const [mbxDisplayName, setMbxDisplayName] = useState("");

  const [selectedMbxForAlias, setSelectedMbxForAlias] = useState("");
  const [aliasLabel, setAliasLabel] = useState("");

  const [ruleName, setRuleName] = useState("Domain Catch-All");
  const [ruleDomainId, setRuleDomainId] = useState("");
  const [ruleMatchField, setRuleMatchField] = useState("catch_all");
  const [ruleMatchValue, setRuleMatchValue] = useState("*");
  const [ruleAction, setRuleAction] = useState("store");
  const [ruleTargetMailboxId, setRuleTargetMailboxId] = useState("");
  const [ruleForwardTo, setRuleForwardTo] = useState("");

  const loadAll = useCallback(async () => {
    const [dRes, mRes, rRes] = await Promise.all([
      fetch("/api/v1/domains"),
      fetch("/api/v1/mailboxes"),
      fetch("/api/v1/routing-rules"),
    ]);
    if (dRes.ok) {
      const d = (await dRes.json()).items as DomainItem[];
      setDomains(d);
      if (d[0]) {
        setMbxDomainId((prev) => prev || d[0]!.id);
        setRuleDomainId((prev) => prev || d[0]!.id);
      }
    }
    if (mRes.ok) {
      const m = (await mRes.json()).items as MailboxItem[];
      setMailboxes(m);
      if (m[0]) {
        setSelectedMbxForAlias((prev) => prev || m[0]!.id);
        setRuleTargetMailboxId((prev) => prev || m[0]!.id);
      }
    }
    if (rRes.ok) {
      setRules((await rRes.json()).items || []);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!selectedMbxForAlias) return;
    fetch(`/api/v1/mailboxes/${selectedMbxForAlias}/aliases`)
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => setAliases(d.items || []));
  }, [selectedMbxForAlias]);

  async function handleAddDomain(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/v1/domains", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hostname: newHostname, receivingMode, sendingMode }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ kind: "err", text: data?.error?.message || "Failed to add domain" });
      return;
    }
    setNewHostname("");
    setMsg({ kind: "ok", text: `Domain ${data.domain.hostname} added with generated DKIM keypair.` });
    await loadAll();
  }

  async function handleCheckDns(domainId: string) {
    const res = await fetch(`/api/v1/domains/${domainId}/dns`);
    if (res.ok) {
      const data = await res.json();
      setDnsHealth((prev) => ({ ...prev, [domainId]: data.checks || [] }));
    }
  }

  async function handleCreateMailbox(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/v1/mailboxes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        domainId: mbxDomainId,
        localPart: mbxLocalPart,
        displayName: mbxDisplayName,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ kind: "err", text: data?.error?.message || "Failed to create mailbox" });
      return;
    }
    setMbxLocalPart("");
    setMbxDisplayName("");
    setMsg({ kind: "ok", text: `Mailbox ${data.mailbox.address} created.` });
    await loadAll();
  }

  async function handleGenerateMasked() {
    if (!selectedMbxForAlias) return;
    setMsg(null);
    const res = await fetch(`/api/v1/mailboxes/${selectedMbxForAlias}/aliases`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isMasked: true, label: aliasLabel }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ kind: "err", text: data?.error?.message || "Failed to generate masked address" });
      return;
    }
    setAliasLabel("");
    setAliases((prev) => [data.alias, ...prev]);
    setMsg({ kind: "ok", text: `Generated masked address: ${data.alias.address}` });
  }

  async function handleToggleAlias(aliasId: string, enabled: boolean) {
    if (!selectedMbxForAlias) return;
    await fetch(`/api/v1/mailboxes/${selectedMbxForAlias}/aliases`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ aliasId, enabled }),
    });
    setAliases((prev) => prev.map((a) => (a.id === aliasId ? { ...a, enabled } : a)));
  }

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/v1/routing-rules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scope: "domain",
        domainId: ruleDomainId,
        name: ruleName,
        matchField: ruleMatchField,
        matchOperator: ruleMatchField === "catch_all" ? "wildcard" : "contains",
        matchValue: ruleMatchField === "catch_all" ? "*" : ruleMatchValue,
        action: ruleAction,
        targetMailboxId: ruleAction === "store" ? ruleTargetMailboxId : null,
        forwardTo: ruleAction === "forward" ? ruleForwardTo : null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ kind: "err", text: data?.error?.message || "Failed to create rule" });
      return;
    }
    setMsg({ kind: "ok", text: `Routing rule "${data.rule.name}" created.` });
    await loadAll();
  }

  async function handleDeleteRule(id: string) {
    await fetch(`/api/v1/routing-rules?id=${id}`, { method: "DELETE" });
    setRules((prev) => prev.filter((r) => r.id !== id));
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <Link
            href="/mail"
            className="mb-1 inline-flex items-center gap-1 text-xs text-[var(--accent)] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Mail
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Mail Settings</h1>
          <p className="text-sm text-[var(--fg-muted)]">
            Manage domains, live DNS health (MX/SPF/DKIM/DMARC), mailboxes, masked aliases, and routing rules.
          </p>
        </div>
      </div>

      {msg && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            msg.kind === "ok"
              ? "border-[var(--success)]/30 bg-[var(--success-soft)] text-[var(--success)]"
              : "border-[var(--danger)]/30 bg-[var(--danger-soft)] text-[var(--danger)]"
          }`}
        >
          {msg.text}
        </div>
      )}

      {/* Domains & DNS Health */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex items-center gap-2">
          <Globe className="h-5 w-5 text-[var(--accent)]" />
          <h2 className="text-base font-semibold">Domains & DNS Health</h2>
        </div>

        <form onSubmit={handleAddDomain} className="mt-4 flex flex-wrap gap-2">
          <input
            type="text"
            value={newHostname}
            onChange={(e) => setNewHostname(e.target.value)}
            required
            placeholder="yourdomain.com"
            className="min-w-48 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
          />
          <select
            value={receivingMode}
            onChange={(e) => setReceivingMode(e.target.value as "relay" | "smtp")}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs"
          >
            <option value="relay">Inbound: CF Relay</option>
            <option value="smtp">Inbound: SMTP :25</option>
          </select>
          <select
            value={sendingMode}
            onChange={(e) => setSendingMode(e.target.value as "smtp" | "resend" | "ses")}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs"
          >
            <option value="smtp">Outbound: SMTP_URL</option>
            <option value="resend">Outbound: Resend API</option>
            <option value="ses">Outbound: AWS SES</option>
          </select>
          <button
            type="submit"
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)]"
          >
            Add Domain
          </button>
        </form>

        <div className="mt-4 space-y-3">
          {domains.map((d) => (
            <div
              key={d.id}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-sm font-semibold">{d.hostname}</span>
                  <span className="ml-2 text-xs text-[var(--fg-muted)]">
                    in: {d.receivingMode} · out: {d.sendingMode}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCheckDns(d.id)}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium hover:border-[var(--border-strong)]"
                >
                  Check Live DNS
                </button>
              </div>

              {dnsHealth[d.id] && (
                <div className="mt-3 space-y-2 border-t border-[var(--border-subtle)] pt-3">
                  {dnsHealth[d.id]!.map((chk) => (
                    <div key={chk.recordType} className="text-xs">
                      <div className="flex items-center gap-2 font-medium">
                        {chk.status === "pass" && (
                          <CheckCircle2 className="h-4 w-4 text-[var(--success)]" />
                        )}
                        {chk.status === "warn" && (
                          <AlertTriangle className="h-4 w-4 text-amber-500" />
                        )}
                        {chk.status === "fail" && (
                          <XCircle className="h-4 w-4 text-[var(--danger)]" />
                        )}
                        <span>{chk.recordType}</span>
                        <span className="font-mono text-[var(--fg-muted)]">{chk.host}</span>
                      </div>
                      <p className="ml-6 text-[var(--fg-muted)]">{chk.detail}</p>
                      <code className="ml-6 mt-1 block break-all rounded bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[11px]">
                        {chk.recommended}
                      </code>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Mailboxes */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex items-center gap-2">
          <Mail className="h-5 w-5 text-[var(--accent)]" />
          <h2 className="text-base font-semibold">Mailboxes</h2>
        </div>

        <form onSubmit={handleCreateMailbox} className="mt-4 flex flex-wrap gap-2">
          <input
            type="text"
            value={mbxLocalPart}
            onChange={(e) => setMbxLocalPart(e.target.value)}
            required
            placeholder="local part (e.g. hello)"
            className="w-40 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
          />
          <select
            value={mbxDomainId}
            onChange={(e) => setMbxDomainId(e.target.value)}
            required
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
          >
            {domains.map((d) => (
              <option key={d.id} value={d.id}>
                @{d.hostname}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={mbxDisplayName}
            onChange={(e) => setMbxDisplayName(e.target.value)}
            required
            placeholder="Display Name"
            className="min-w-40 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={domains.length === 0}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)] disabled:opacity-50"
          >
            Create Mailbox
          </button>
        </form>

        {mailboxes.length > 0 && (
          <ul className="mt-4 divide-y divide-[var(--border-subtle)] text-sm">
            {mailboxes.map((m) => (
              <li key={m.id} className="flex items-center justify-between py-2">
                <span className="font-mono">{m.address}</span>
                <span className="text-xs text-[var(--fg-muted)]">{m.displayName}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Masked Aliases */}
      {mailboxes.length > 0 && (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-[var(--accent)]" />
            <h2 className="text-base font-semibold">Masked Email Aliases</h2>
          </div>
          <p className="mt-1 text-xs text-[var(--fg-muted)]">
            Generate disposable aliases. Disabling a masked alias rejects mail instead of falling through to catch-all.
          </p>

          <div className="mt-3 flex flex-wrap gap-2">
            <select
              value={selectedMbxForAlias}
              onChange={(e) => setSelectedMbxForAlias(e.target.value)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
            >
              {mailboxes.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.address}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={aliasLabel}
              onChange={(e) => setAliasLabel(e.target.value)}
              placeholder="Label (e.g. Shopping site)"
              className="min-w-44 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
            />
            <button
              type="button"
              onClick={() => void handleGenerateMasked()}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-fg)]"
            >
              Generate Masked Address
            </button>
          </div>

          {aliases.length > 0 && (
            <ul className="mt-3 divide-y divide-[var(--border-subtle)] text-xs">
              {aliases.map((a) => (
                <li key={a.id} className="flex items-center justify-between py-2">
                  <div>
                    <span className="font-mono font-medium">{a.address}</span>
                    {a.label && <span className="ml-2 text-[var(--fg-muted)]">({a.label})</span>}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleAlias(a.id, !a.enabled)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                      a.enabled
                        ? "bg-[var(--success-soft)] text-[var(--success)]"
                        : "bg-[var(--danger-soft)] text-[var(--danger)]"
                    }`}
                  >
                    {a.enabled ? "Active" : "Disabled (Rejecting)"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Routing Rules & Domain Catch-All */}
      {domains.length > 0 && (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-[var(--accent)]" />
            <h2 className="text-base font-semibold">Routing Rules & Catch-All (*)</h2>
          </div>

          <form onSubmit={handleCreateRule} className="mt-4 grid gap-2 sm:grid-cols-3">
            <input
              type="text"
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              required
              placeholder="Rule name"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
            />
            <select
              value={ruleDomainId}
              onChange={(e) => setRuleDomainId(e.target.value)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
            >
              {domains.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.hostname}
                </option>
              ))}
            </select>
            <select
              value={ruleMatchField}
              onChange={(e) => setRuleMatchField(e.target.value)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
            >
              <option value="catch_all">Catch-All (*)</option>
              <option value="from">From contains</option>
              <option value="to">To contains</option>
              <option value="subject">Subject contains</option>
            </select>

            {ruleMatchField !== "catch_all" && (
              <input
                type="text"
                value={ruleMatchValue}
                onChange={(e) => setRuleMatchValue(e.target.value)}
                required
                placeholder="Match value"
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
              />
            )}

            <select
              value={ruleAction}
              onChange={(e) => setRuleAction(e.target.value)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
            >
              <option value="store">Store in mailbox</option>
              <option value="forward">Forward to email</option>
              <option value="reject">Reject (Block)</option>
            </select>

            {ruleAction === "store" && (
              <select
                value={ruleTargetMailboxId}
                onChange={(e) => setRuleTargetMailboxId(e.target.value)}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
              >
                {mailboxes.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.address}
                  </option>
                ))}
              </select>
            )}

            {ruleAction === "forward" && (
              <input
                type="email"
                value={ruleForwardTo}
                onChange={(e) => setRuleForwardTo(e.target.value)}
                required
                placeholder="forward@external.com"
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
              />
            )}

            <button
              type="submit"
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-fg)]"
            >
              Add Rule
            </button>
          </form>

          {rules.length > 0 && (
            <ul className="mt-4 divide-y divide-[var(--border-subtle)] text-xs">
              {rules.map((r) => (
                <li key={r.id} className="flex items-center justify-between py-2">
                  <div>
                    <span className="font-semibold">{r.name}</span>
                    <span className="ml-2 font-mono text-[var(--fg-muted)]">
                      [{r.matchField}:{r.matchValue}] → {r.action}
                      {r.forwardTo ? ` (${r.forwardTo})` : ""}
                    </span>
                    <span className="ml-2 text-[var(--fg-muted)]">· hits: {r.matchCount}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteRule(r.id)}
                    className="rounded p-1 text-[var(--fg-muted)] hover:text-[var(--danger)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
