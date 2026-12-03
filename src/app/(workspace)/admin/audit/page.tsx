"use client";

import { useEffect, useState } from "react";
import { Activity, ArchiveRestore, Download, HardDrive, Shield } from "lucide-react";

interface BackupEntry {
  id: string;
  filename: string;
  sizeBytes: number;
  createdAt: number;
}

interface AuditEntry {
  id: string;
  actorType: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  ip: string;
  createdAt: number;
}

interface JobEntry {
  id: string;
  type: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  runAt: number;
}

export default function AdminAuditPage() {
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [jobs, setJobs] = useState<JobEntry[]>([]);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [workerRunning, setWorkerRunning] = useState(false);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/v1/admin/audit-logs?limit=50")
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => setLogs(d.items || []));

    fetch("/api/v1/admin/jobs")
      .then((r) => (r.ok ? r.json() : { items: [], workerRunning: false }))
      .then((d) => {
        setJobs(d.items || []);
        setWorkerRunning(Boolean(d.workerRunning));
      });

    fetch("/api/v1/admin/backups")
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => setBackups(d.items || []));
  }, []);

  async function handleCreateBackup() {
    setBackupMsg(null);
    const res = await fetch("/api/v1/admin/backups", { method: "POST" });
    const d = await res.json();
    if (res.ok) {
      setBackups((prev) => [d.backup, ...prev]);
      setBackupMsg(`Created backup ${d.backup.filename}`);
    } else {
      setBackupMsg(d?.error?.message || "Backup failed");
    }
  }

  async function handleRestoreBackup(id: string) {
    if (!window.confirm(`Restore database & blobs from ${id}? Requires recent step-up verification.`)) {
      return;
    }
    const res = await fetch(`/api/v1/admin/backups/${id}/restore`, { method: "POST" });
    const d = await res.json();
    if (res.ok) setBackupMsg(`Restored ${id} (${d.restoredBlobs} blobs).`);
    else setBackupMsg(d?.error?.message || "Restore failed (verify password in Security Settings first)");
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Audit Logs, Backups & Worker</h1>
        <p className="mt-1 text-sm text-[var(--fg-muted)]">
          SQLite snapshots, immutable security event history, and persistent background job queue.
        </p>
      </div>

      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <HardDrive className="h-5 w-5 text-[var(--accent)]" />
            <h2 className="text-base font-semibold">Backups & One-Click Restore</h2>
          </div>
          <button
            type="button"
            onClick={() => void handleCreateBackup()}
            className="rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-[var(--accent-fg)]"
          >
            Create Backup Now
          </button>
        </div>

        {backupMsg && (
          <p className="mb-3 rounded-lg bg-[var(--accent-soft)] px-3 py-2 text-xs text-[var(--accent)]">
            {backupMsg}
          </p>
        )}

        {backups.length === 0 ? (
          <p className="text-sm text-[var(--fg-muted)]">No backups created yet.</p>
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)] text-xs">
            {backups.map((b) => (
              <li key={b.id} className="flex items-center justify-between py-2">
                <div>
                  <span className="font-mono font-medium">{b.filename}</span>
                  <span className="ml-2 text-[var(--fg-muted)]">
                    {(b.sizeBytes / 1024).toFixed(1)} KB
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={`/api/v1/admin/backups?download=${encodeURIComponent(b.id)}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 hover:bg-[var(--bg-elevated)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleRestoreBackup(b.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--danger)]/40 px-2.5 py-1 text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                  >
                    <ArchiveRestore className="h-3.5 w-3.5" />
                    Restore
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-[var(--accent)]" />
            <h2 className="text-base font-semibold">Background Job Queue</h2>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              workerRunning
                ? "bg-[var(--success-soft)] text-[var(--success)]"
                : "bg-[var(--danger-soft)] text-[var(--danger)]"
            }`}
          >
            Worker: {workerRunning ? "Running" : "Stopped"}
          </span>
        </div>

        {jobs.length === 0 ? (
          <p className="text-sm text-[var(--fg-muted)]">No background jobs queued yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] text-[var(--fg-muted)]">
                <tr>
                  <th className="py-2 pr-4">Type</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Attempts</th>
                  <th className="py-2 pr-4">Run At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {jobs.map((j) => (
                  <tr key={j.id}>
                    <td className="py-2 pr-4 font-mono">{j.type}</td>
                    <td className="py-2 pr-4">{j.status}</td>
                    <td className="py-2 pr-4">
                      {j.attempts}/{j.maxAttempts}
                    </td>
                    <td className="py-2 pr-4 text-[var(--fg-muted)]">
                      {new Date(j.runAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="mb-4 flex items-center gap-2">
          <Shield className="h-5 w-5 text-[var(--accent)]" />
          <h2 className="text-base font-semibold">Recent Security Audit Logs</h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-subtle)] text-[var(--fg-muted)]">
              <tr>
                <th className="py-2 pr-4">Time</th>
                <th className="py-2 pr-4">Action</th>
                <th className="py-2 pr-4">Actor</th>
                <th className="py-2 pr-4">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {logs.map((entry) => (
                <tr key={entry.id}>
                  <td className="py-2 pr-4 text-[var(--fg-muted)]">
                    {new Date(entry.createdAt).toLocaleString()}
                  </td>
                  <td className="py-2 pr-4 font-mono font-medium">{entry.action}</td>
                  <td className="py-2 pr-4">{entry.actorType}</td>
                  <td className="py-2 pr-4 font-mono text-[var(--fg-muted)]">{entry.ip}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
