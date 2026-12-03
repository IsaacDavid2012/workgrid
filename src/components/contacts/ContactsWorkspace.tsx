"use client";

import { useCallback, useEffect, useState } from "react";
import { Ban, Download, Mail, Plus, Search, Trash2, Upload, User } from "lucide-react";

interface ContactItem {
  id: string;
  email: string;
  name: string;
  company: string;
  phone: string;
  notes: string;
  isBlocked: boolean;
}

interface MailHistoryItem {
  id: string;
  subject: string;
  direction: string;
  createdAt: number;
}

export function ContactsWorkspace() {
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<ContactItem | null>(null);
  const [history, setHistory] = useState<MailHistoryItem[]>([]);
  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [phone, setPhone] = useState("");
  const [banner, setBanner] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/v1/contacts${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`);
    if (res.ok) setContacts((await res.json()).items || []);
  }, [query]);

  useEffect(() => {
    void load();
  }, [load]);

  async function selectContact(c: ContactItem) {
    setSelected(c);
    const res = await fetch(`/api/v1/contacts/${c.id}/history`);
    if (res.ok) setHistory((await res.json()).items || []);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/v1/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, name, company, phone }),
    });
    if (res.ok) {
      setEmail("");
      setName("");
      setCompany("");
      setPhone("");
      setAdding(false);
      void load();
    }
  }

  async function handleToggleBlock(c: ContactItem) {
    await fetch("/api/v1/contacts", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: c.id, isBlocked: !c.isBlocked }),
    });
    const updated = { ...c, isBlocked: !c.isBlocked };
    setSelected(updated);
    setContacts((prev) => prev.map((x) => (x.id === c.id ? updated : x)));
    setBanner(
      updated.isBlocked
        ? `Blocked ${c.email} and created mailbox reject rule.`
        : `Unblocked ${c.email}.`,
    );
  }

  async function handleDelete(id: string) {
    await fetch(`/api/v1/contacts?id=${id}`, { method: "DELETE" });
    setSelected(null);
    void load();
  }

  async function handleImport(file: File | null) {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/v1/contacts/import", { method: "POST", body: fd });
    const d = await res.json();
    if (res.ok) {
      setBanner(`Imported ${d.imported} new, updated ${d.updated} contact(s).`);
      void load();
    } else {
      setBanner(d?.error?.message || "Import failed");
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
        <div className="flex flex-1 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 sm:max-w-xs">
          <Search className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search contacts..."
            className="w-full bg-transparent text-xs focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 hover:bg-[var(--bg-elevated)]">
            <Upload className="h-3.5 w-3.5" />
            Import .vcf / .csv
            <input
              type="file"
              accept=".vcf,.csv"
              className="sr-only"
              onChange={(e) => void handleImport(e.target.files?.[0] ?? null)}
            />
          </label>
          <a
            href="/api/v1/contacts?format=vcf"
            className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 hover:bg-[var(--bg-elevated)]"
          >
            <Download className="h-3.5 w-3.5" />
            Export .vcf
          </a>
          <button
            type="button"
            onClick={() => setAdding((p) => !p)}
            className="flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1.5 font-medium text-[var(--accent-fg)]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Contact
          </button>
        </div>
      </div>

      {banner && (
        <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-4 py-2 text-xs text-[var(--accent)]">
          {banner}
        </div>
      )}

      {adding && (
        <form
          onSubmit={handleCreate}
          className="grid gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:grid-cols-5"
        >
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name"
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
          />
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            placeholder="Email"
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
          />
          <input
            type="text"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            placeholder="Company"
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
          />
          <input
            type="text"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Phone"
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-fg)]"
          >
            Save
          </button>
        </form>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-2">
          {contacts.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--fg-muted)]">
              No contacts yet. Inbound emails auto-harvest senders here!
            </div>
          ) : (
            contacts.map((c) => (
              <div
                key={c.id}
                onClick={() => void selectContact(c)}
                className={`flex cursor-pointer items-center justify-between px-4 py-3 text-xs ${
                  selected?.id === c.id ? "bg-[var(--accent-soft)]" : "hover:bg-[var(--bg-elevated)]/60"
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-xs font-semibold">
                    {(c.name || c.email)[0]?.toUpperCase()}
                  </div>
                  <div>
                    <div className="font-medium">
                      {c.name || c.email}{" "}
                      {c.isBlocked && (
                        <span className="ml-1 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[10px] text-[var(--danger)]">
                          Blocked
                        </span>
                      )}
                    </div>
                    <div className="text-[var(--fg-muted)]">
                      {c.email}
                      {c.company ? ` · ${c.company}` : ""}
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          {!selected ? (
            <div className="flex h-48 flex-col items-center justify-center text-xs text-[var(--fg-muted)]">
              <User className="mb-2 h-6 w-6 opacity-40" />
              Select a contact
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-semibold">{selected.name || selected.email}</h2>
                <p className="font-mono text-xs text-[var(--fg-muted)]">{selected.email}</p>
                {selected.company && <p className="mt-1 text-xs">{selected.company}</p>}
                {selected.phone && <p className="text-xs text-[var(--fg-muted)]">{selected.phone}</p>}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleToggleBlock(selected)}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] py-1.5 text-xs hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                >
                  <Ban className="h-3.5 w-3.5" />
                  {selected.isBlocked ? "Unblock" : "Block Sender"}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(selected.id)}
                  className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--fg-muted)] hover:text-[var(--danger)]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <div className="border-t border-[var(--border-subtle)] pt-3">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--fg-muted)]">
                  <Mail className="h-3.5 w-3.5" />
                  Recent Emails ({history.length})
                </div>
                {history.length === 0 ? (
                  <p className="text-xs text-[var(--fg-muted)]">No email history.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {history.map((h) => (
                      <li key={h.id} className="truncate">
                        <span className="text-[var(--fg-muted)]">
                          {new Date(h.createdAt).toLocaleDateString()}:
                        </span>{" "}
                        {h.subject || "(no subject)"}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
