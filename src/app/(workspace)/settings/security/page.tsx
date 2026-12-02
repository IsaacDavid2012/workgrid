"use client";

import { useCallback, useEffect, useState } from "react";
import { startRegistration } from "@simplewebauthn/browser";
import { Check, Copy, Key, KeyRound, Lock, ShieldCheck, Trash2 } from "lucide-react";

interface MeData {
  user: {
    id: string;
    email: string;
    displayName: string;
    role: "admin" | "user";
    totpEnabled: boolean;
  };
  stepUpFresh: boolean;
}

interface PasskeyItem {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
}

interface ApiKeyItem {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: number | null;
  revokedAt: number | null;
  createdAt: number;
}

const ALL_SCOPES = [
  "mail:read",
  "mail:write",
  "mail:send",
  "calendar:read",
  "calendar:write",
  "notes:read",
  "notes:write",
  "rss:read",
  "rss:write",
  "files:read",
  "files:write",
  "contacts:read",
  "contacts:write",
  "admin",
];

export default function SecuritySettingsPage() {
  const [me, setMe] = useState<MeData | null>(null);
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([]);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Step-up password
  const [stepUpPassword, setStepUpPassword] = useState("");

  // TOTP setup state
  const [totpSetup, setTotpSetup] = useState<{
    secretBase32: string;
    qrCodeDataUrl: string;
  } | null>(null);
  const [totpVerifyCode, setTotpVerifyCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  // Passkey register
  const [passkeyName, setPasskeyName] = useState("");

  // API key create
  const [keyName, setKeyName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<string[]>(["mail:read"]);
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Change password
  const [newPassword, setNewPassword] = useState("");

  const loadAll = useCallback(async () => {
    const [meRes, pkRes, akRes] = await Promise.all([
      fetch("/api/v1/auth/me"),
      fetch("/api/v1/auth/passkey/list"),
      fetch("/api/v1/api-keys"),
    ]);
    if (meRes.ok) setMe(await meRes.json());
    if (pkRes.ok) setPasskeys((await pkRes.json()).items || []);
    if (akRes.ok) setApiKeys((await akRes.json()).items || []);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleStepUp(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const res = await fetch("/api/v1/auth/step-up", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: stepUpPassword }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage({ kind: "err", text: data?.error?.message || "Verification failed" });
      return;
    }
    setStepUpPassword("");
    setMessage({ kind: "ok", text: "Identity verified for the next 5 minutes." });
    await loadAll();
  }

  async function handleStartTotp() {
    setMessage(null);
    const res = await fetch("/api/v1/auth/totp/setup", { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      setMessage({ kind: "err", text: data?.error?.message || "Could not start TOTP setup" });
      return;
    }
    setTotpSetup({ secretBase32: data.secretBase32, qrCodeDataUrl: data.qrCodeDataUrl });
  }

  async function handleConfirmTotp(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const res = await fetch("/api/v1/auth/totp/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: totpVerifyCode }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage({ kind: "err", text: data?.error?.message || "Invalid TOTP code" });
      return;
    }
    setTotpSetup(null);
    setTotpVerifyCode("");
    setRecoveryCodes(data.recoveryCodes);
    setMessage({ kind: "ok", text: "TOTP 2FA enabled. Save your single-use recovery codes now." });
    await loadAll();
  }

  async function handleDisableTotp() {
    setMessage(null);
    const res = await fetch("/api/v1/auth/totp/disable", { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      setMessage({ kind: "err", text: data?.error?.message || "Could not disable TOTP" });
      return;
    }
    setRecoveryCodes(null);
    setMessage({ kind: "ok", text: "TOTP 2FA disabled." });
    await loadAll();
  }

  async function handleRegisterPasskey(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    try {
      const optsRes = await fetch("/api/v1/auth/passkey/register/options", { method: "POST" });
      const optsData = await optsRes.json();
      if (!optsRes.ok) {
        setMessage({ kind: "err", text: optsData?.error?.message || "Could not start passkey registration" });
        return;
      }

      const attestation = await startRegistration({ optionsJSON: optsData.options });

      const verifyRes = await fetch("/api/v1/auth/passkey/register/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ response: attestation, name: passkeyName || "My Passkey" }),
      });
      const verifyData = await verifyRes.json();
      if (!verifyRes.ok) {
        setMessage({ kind: "err", text: verifyData?.error?.message || "Passkey registration failed" });
        return;
      }

      setPasskeyName("");
      setMessage({ kind: "ok", text: `Passkey "${verifyData.passkey.name}" registered.` });
      await loadAll();
    } catch (err) {
      setMessage({
        kind: "err",
        text: err instanceof Error ? err.message : "Passkey registration cancelled",
      });
    }
  }

  async function handleDeletePasskey(id: string) {
    setMessage(null);
    const res = await fetch("/api/v1/auth/passkey/list", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage({ kind: "err", text: data?.error?.message || "Could not remove passkey" });
      return;
    }
    setMessage({ kind: "ok", text: "Passkey removed." });
    await loadAll();
  }

  async function handleCreateApiKey(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const res = await fetch("/api/v1/api-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: keyName, scopes: selectedScopes }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage({ kind: "err", text: data?.error?.message || "Could not create API key" });
      return;
    }
    setKeyName("");
    setCreatedSecret(data.secretKey);
    setMessage({ kind: "ok", text: "API key created. Copy it now — it will not be shown again." });
    await loadAll();
  }

  async function handleRevokeApiKey(id: string) {
    setMessage(null);
    const res = await fetch(`/api/v1/api-keys/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json();
      setMessage({ kind: "err", text: data?.error?.message || "Could not revoke key" });
      return;
    }
    setMessage({ kind: "ok", text: "API key revoked." });
    await loadAll();
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const res = await fetch("/api/v1/auth/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ newPassword }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage({ kind: "err", text: data?.error?.message || "Password change failed" });
      return;
    }
    setNewPassword("");
    setMessage({
      kind: "ok",
      text: "Password updated. All other sessions and API keys were revoked.",
    });
    await loadAll();
  }

  function toggleScope(scope: string) {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Security Settings</h1>
        <p className="mt-1 text-sm text-[var(--fg-muted)]">
          Manage Passkeys, TOTP two-factor authentication, scoped API keys, and password.
        </p>
      </div>

      {message && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            message.kind === "ok"
              ? "border-[var(--success)]/30 bg-[var(--success-soft)] text-[var(--success)]"
              : "border-[var(--danger)]/30 bg-[var(--danger-soft)] text-[var(--danger)]"
          }`}
        >
          {message.text}
        </div>
      )}

      {/* Step-up Auth Banner */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Step-Up Verification</h2>
            <p className="text-xs text-[var(--fg-muted)]">
              Sensitive changes (password, Passkeys, TOTP, admin API keys) require password confirmation within the last 5 minutes.
            </p>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              me?.stepUpFresh
                ? "bg-[var(--success-soft)] text-[var(--success)]"
                : "bg-[var(--bg-elevated)] text-[var(--fg-muted)]"
            }`}
          >
            {me?.stepUpFresh ? "Verified (active)" : "Verification required"}
          </span>
        </div>

        {!me?.stepUpFresh && (
          <form onSubmit={handleStepUp} className="mt-4 flex flex-wrap gap-2">
            <input
              type="password"
              value={stepUpPassword}
              onChange={(e) => setStepUpPassword(e.target.value)}
              placeholder="Enter current password to unlock sensitive actions"
              required
              className="min-w-64 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
            >
              Verify Identity
            </button>
          </form>
        )}
      </section>

      {/* TOTP 2FA */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-[var(--accent)]" />
            <div>
              <h2 className="text-base font-semibold">Authenticator App (TOTP 2FA)</h2>
              <p className="text-xs text-[var(--fg-muted)]">
                Status: {me?.user.totpEnabled ? "Enabled" : "Not enabled"}
              </p>
            </div>
          </div>
          {me?.user.totpEnabled ? (
            <button
              type="button"
              onClick={handleDisableTotp}
              className="rounded-lg border border-[var(--danger)]/40 px-3 py-1.5 text-xs font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)]"
            >
              Disable 2FA
            </button>
          ) : (
            !totpSetup && (
              <button
                type="button"
                onClick={handleStartTotp}
                className="rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
              >
                Enable 2FA
              </button>
            )
          )}
        </div>

        {totpSetup && (
          <div className="mt-4 flex flex-col gap-4 border-t border-[var(--border-subtle)] pt-4 sm:flex-row">
            <img
              src={totpSetup.qrCodeDataUrl}
              alt="TOTP QR Code"
              className="h-44 w-44 rounded-xl border border-[var(--border-subtle)] bg-white p-2"
            />
            <div className="flex-1 space-y-3">
              <p className="text-xs text-[var(--fg-muted)]">
                Scan this QR code with your authenticator app, or enter the secret key manually:
              </p>
              <code className="block rounded-lg bg-[var(--bg-elevated)] px-3 py-2 font-mono text-xs">
                {totpSetup.secretBase32}
              </code>
              <form onSubmit={handleConfirmTotp} className="flex gap-2">
                <input
                  type="text"
                  value={totpVerifyCode}
                  onChange={(e) => setTotpVerifyCode(e.target.value)}
                  placeholder="6-digit code"
                  required
                  className="w-40 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-sm"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)]"
                >
                  Confirm & Enable
                </button>
              </form>
            </div>
          </div>
        )}

        {recoveryCodes && (
          <div className="mt-4 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--accent)]">
              Single-Use Recovery Codes (Save Now)
            </h3>
            <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-xs sm:grid-cols-5">
              {recoveryCodes.map((c) => (
                <div key={c} className="rounded bg-[var(--bg-surface)] px-2 py-1 text-center">
                  {c}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Passkeys */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex items-center gap-2.5">
          <KeyRound className="h-5 w-5 text-[var(--accent)]" />
          <div>
            <h2 className="text-base font-semibold">Passkeys (WebAuthn)</h2>
            <p className="text-xs text-[var(--fg-muted)]">
              Passwordless sign-in with Touch ID, Face ID, Windows Hello, or hardware security keys.
            </p>
          </div>
        </div>

        <form onSubmit={handleRegisterPasskey} className="mt-4 flex flex-wrap gap-2">
          <input
            type="text"
            value={passkeyName}
            onChange={(e) => setPasskeyName(e.target.value)}
            placeholder="Passkey label (e.g. MacBook Touch ID)"
            className="min-w-56 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
          >
            Add Passkey
          </button>
        </form>

        {passkeys.length > 0 && (
          <ul className="mt-4 divide-y divide-[var(--border-subtle)]">
            {passkeys.map((pk) => (
              <li key={pk.id} className="flex items-center justify-between py-2.5 text-sm">
                <div>
                  <span className="font-medium">{pk.name}</span>
                  <span className="ml-2 text-xs text-[var(--fg-muted)]">
                    Added {new Date(pk.createdAt).toLocaleDateString()}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeletePasskey(pk.id)}
                  className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Scoped API Keys */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex items-center gap-2.5">
          <Key className="h-5 w-5 text-[var(--accent)]" />
          <div>
            <h2 className="text-base font-semibold">Scoped Bearer API Keys</h2>
            <p className="text-xs text-[var(--fg-muted)]">
              Create least-privilege <code className="font-mono">wg_...</code> keys hashed with SHA-256 at rest.
            </p>
          </div>
        </div>

        <form onSubmit={handleCreateApiKey} className="mt-4 space-y-3">
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              required
              placeholder="Key name (e.g. CLI automation)"
              className="min-w-56 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={selectedScopes.length === 0}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)] disabled:opacity-50"
            >
              Generate Key
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {ALL_SCOPES.filter((s) => s !== "admin" || me?.user.role === "admin").map((scope) => {
              const checked = selectedScopes.includes(scope);
              return (
                <button
                  key={scope}
                  type="button"
                  onClick={() => toggleScope(scope)}
                  className={`rounded-full border px-2.5 py-1 font-mono text-[11px] transition ${
                    checked
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-[var(--border-subtle)] text-[var(--fg-muted)]"
                  }`}
                >
                  {scope}
                </button>
              );
            })}
          </div>
        </form>

        {createdSecret && (
          <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3.5 py-2.5">
            <code className="truncate font-mono text-xs text-[var(--fg-primary)]">
              {createdSecret}
            </code>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(createdSecret);
                setCopiedSecret(true);
                setTimeout(() => setCopiedSecret(false), 2000);
              }}
              className="flex shrink-0 items-center gap-1 rounded-lg bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium"
            >
              {copiedSecret ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedSecret ? "Copied" : "Copy"}
            </button>
          </div>
        )}

        {apiKeys.length > 0 && (
          <ul className="mt-4 divide-y divide-[var(--border-subtle)]">
            {apiKeys.map((k) => (
              <li key={k.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{k.name}</span>
                    <code className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-xs text-[var(--fg-muted)]">
                      {k.keyPrefix}…
                    </code>
                    {k.revokedAt && (
                      <span className="rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--danger)]">
                        Revoked
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--fg-muted)]">
                    Scopes: {k.scopes.join(", ")}
                  </div>
                </div>
                {!k.revokedAt && (
                  <button
                    type="button"
                    onClick={() => handleRevokeApiKey(k.id)}
                    className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-xs text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                  >
                    Revoke
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Change Password */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex items-center gap-2.5">
          <Lock className="h-5 w-5 text-[var(--accent)]" />
          <div>
            <h2 className="text-base font-semibold">Change Password</h2>
            <p className="text-xs text-[var(--fg-muted)]">
              Minimum 10 characters (Argon2id). Revokes all other sessions and API keys.
            </p>
          </div>
        </div>
        <form onSubmit={handleChangePassword} className="mt-4 flex flex-wrap gap-2">
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            minLength={10}
            required
            placeholder="New password (min 10 characters)"
            className="min-w-64 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)]"
          >
            Update Password
          </button>
        </form>
      </section>
    </div>
  );
}
