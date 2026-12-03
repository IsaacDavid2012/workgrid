"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { startAuthentication } from "@simplewebauthn/browser";
import { KeyRound, Lock } from "lucide-react";
import type { BrandingPublic } from "@/modules/branding/service";

export function LoginForm({ branding }: { branding: BrandingPublic }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [needsTotp, setNeedsTotp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          ...(needsTotp ? { totpCode } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data?.error?.code === "TOTP_REQUIRED") {
          setNeedsTotp(true);
          return;
        }
        setError(data?.error?.message || "Sign in failed");
        return;
      }
      router.push("/mail");
      router.refresh();
    } catch {
      setError("Network error while signing in");
    } finally {
      setLoading(false);
    }
  }

  async function handlePasskeyLogin() {
    setError(null);
    setLoading(true);
    try {
      const optsRes = await fetch("/api/v1/auth/passkey/login/options", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(email ? { email } : {}),
      });
      const optsData = await optsRes.json();
      if (!optsRes.ok) {
        setError(optsData?.error?.message || "Could not start passkey sign-in");
        return;
      }

      const assertion = await startAuthentication({ optionsJSON: optsData.options });

      const verifyRes = await fetch("/api/v1/auth/passkey/login/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeId: optsData.challengeId,
          response: assertion,
        }),
      });
      const verifyData = await verifyRes.json();
      if (!verifyRes.ok) {
        setError(verifyData?.error?.message || "Passkey verification failed");
        return;
      }
      router.push("/mail");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Passkey sign-in cancelled");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] p-4">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-xl sm:p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          {branding.hasLogo ? (
            <img
              src={`/api/branding/asset/logo?v=${branding.updatedAt}`}
              alt={branding.appName}
              className="mb-3 max-h-12 object-contain"
            />
          ) : (
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent)] text-lg font-bold text-[var(--accent-fg)] shadow-sm">
              {(branding.appName[0] || "W").toUpperCase()}
            </div>
          )}
          <h1 className="text-xl font-semibold tracking-tight">{branding.appName}</h1>
          {branding.tagline && (
            <p className="mt-1 text-sm text-[var(--fg-muted)]">{branding.tagline}</p>
          )}
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3.5 py-2.5 text-sm text-[var(--danger)]">
            {error}
          </div>
        )}

        <form onSubmit={handlePasswordLogin} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">
              Email
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="username webauthn"
              placeholder="you@yourdomain.com"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
          </div>

          {needsTotp && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--fg-muted)]">
                Authenticator or Recovery Code
              </label>
              <input
                type="text"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                required
                autoFocus
                placeholder="123456 or A1B2C3-D4E5F6"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-sm"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            <Lock className="h-4 w-4" />
            {loading ? "Signing in..." : needsTotp ? "Verify Code" : "Sign In"}
          </button>
        </form>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-[var(--border-subtle)]" />
          <span className="text-xs text-[var(--fg-muted)]">or</span>
          <div className="h-px flex-1 bg-[var(--border-subtle)]" />
        </div>

        <button
          type="button"
          onClick={handlePasskeyLogin}
          disabled={loading}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5 text-sm font-medium text-[var(--fg-primary)] transition hover:border-[var(--border-strong)] disabled:opacity-50"
        >
          <KeyRound className="h-4 w-4 text-[var(--accent)]" />
          Sign in with Passkey
        </button>

        <div className="mt-5 text-center">
          <Link
            href="/welcome"
            className="text-xs font-medium text-[var(--fg-muted)] transition hover:text-[var(--fg-primary)]"
          >
            Explore features & benefits
          </Link>
        </div>

        {branding.footerText && (
          <p className="mt-4 text-center text-xs text-[var(--fg-muted)]">{branding.footerText}</p>
        )}
      </div>
    </div>
  );
}
