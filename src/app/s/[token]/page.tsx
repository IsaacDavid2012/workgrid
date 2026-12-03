"use client";

import { use, useEffect, useState } from "react";
import { Download, Lock } from "lucide-react";

export default function PublicShareFilePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const [requiresPassword, setRequiresPassword] = useState(false);
  const [file, setFile] = useState<{ name: string; sizeBytes: number } | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/v1/public/share/${token}`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) {
          setError(d?.error?.message || "Shared file unavailable");
          return;
        }
        setRequiresPassword(Boolean(d.requiresPassword));
        if (d.file) setFile(d.file);
      })
      .finally(() => setLoading(false));
  }, [token]);

  async function handleDownload(e?: React.FormEvent) {
    e?.preventDefault();
    setError(null);
    const res = await fetch(`/api/v1/public/share/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(password ? { password } : {}),
    });
    if (!res.ok) {
      const d = await res.json();
      setError(d?.error?.message || "Download failed");
      return;
    }
    const blob = await res.blob();
    const disp = res.headers.get("content-disposition") || "";
    const match = disp.match(/filename="([^"]+)"/);
    const filename = match?.[1] || file?.name || "download";
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] p-4">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-center shadow-xl">
        {loading ? (
          <p className="text-sm text-[var(--fg-muted)]">Loading shared file...</p>
        ) : error && !requiresPassword ? (
          <p className="text-sm text-[var(--danger)]">{error}</p>
        ) : requiresPassword ? (
          <form onSubmit={handleDownload} className="space-y-4">
            <Lock className="mx-auto h-8 w-8 text-[var(--accent)]" />
            <h1 className="text-lg font-semibold">Password-Protected File</h1>
            {error && <p className="text-xs text-[var(--danger)]">{error}</p>}
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              placeholder="Enter password"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--accent-fg)]"
            >
              <Download className="h-4 w-4" />
              Unlock & Download
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            <h1 className="text-lg font-semibold">{file?.name}</h1>
            <p className="text-xs text-[var(--fg-muted)]">
              {file ? `${(file.sizeBytes / 1024).toFixed(1)} KB` : ""}
            </p>
            <button
              type="button"
              onClick={() => void handleDownload()}
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[var(--accent-fg)]"
            >
              <Download className="h-4 w-4" />
              Download File
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
