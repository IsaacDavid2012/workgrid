"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Bell,
  BookOpen,
  Calendar,
  Check,
  Copy,
  Database,
  FolderOpen,
  Globe,
  HardDrive,
  KeyRound,
  Lock,
  Mail,
  Moon,
  Palette,
  Search,
  Server,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Terminal,
} from "lucide-react";
import type { BrandingPublic } from "@/modules/branding/service";

interface MarketingClientProps {
  branding: BrandingPublic;
  isAuthenticated: boolean;
  needsSetup: boolean;
}

type PreviewTab = "mail" | "calendar" | "notes" | "files";

interface FeatureGroup {
  id: string;
  number: string;
  title: string;
  summary: string;
  icon: typeof Mail;
  items: { name: string; detail: string }[];
}

const FEATURE_GROUPS: FeatureGroup[] = [
  {
    id: "mail",
    number: "01",
    title: "Mail & Custom Domains",
    summary:
      "Full-featured email on your own domains with zero third-party inbox tracking and built-in deliverability diagnostics.",
    icon: Mail,
    items: [
      {
        name: "Personal, Shared & Masked Addresses",
        detail:
          "Run personal mailboxes, team aliases, and one-click masked addresses with a 3-phase routing engine (block rules, exact/masked matches, catch-all).",
      },
      {
        name: "Flexible Inbound & Outbound",
        detail:
          "Receive via HMAC-signed Cloudflare Email Routing Worker or the built-in SMTP server; send via SMTP, Resend, or AWS SES.",
      },
      {
        name: "Sandboxed Security Viewer",
        detail:
          "Server-side HTML sanitization rendered inside a sandboxed iframe with remote tracking images blocked by default.",
      },
      {
        name: "Authentication & Spam Scoring",
        detail:
          "Automatic SPF, DKIM, and DMARC verification on every inbound message plus a live DNS health checker for your domains.",
      },
      {
        name: "Undo-Send, Scheduled Send & FTS5 Search",
        detail:
          "Cancel accidental sends, queue messages for later delivery, and search across threads and attachments in milliseconds.",
      },
    ],
  },
  {
    id: "calendar",
    number: "02",
    title: "Calendar & Public Booking",
    summary:
      "Replace separate calendar and scheduling subscriptions with DST-safe recurrence and white-label booking links.",
    icon: Calendar,
    items: [
      {
        name: "Agenda, Day, Week & Month Views",
        detail:
          "Fast responsive calendar UI built for desktop keyboards and mobile thumbs alike.",
      },
      {
        name: "DST-Aware RFC 5545 Recurrence",
        detail:
          "Full RRULE expansion with per-occurrence overrides so recurring meetings stay accurate across daylight saving transitions.",
      },
      {
        name: "Google Calendar Import & .ics Feeds",
        detail:
          "Idempotent .ics import from Google Calendar or Apple Calendar plus private subscribable .ics feed URLs.",
      },
      {
        name: "Branded /book/<slug> Scheduling",
        detail:
          "Share public booking pages with your own logo, availability windows, atomic SQLite double-booking protection, and signed cancellation links.",
      },
    ],
  },
  {
    id: "notes-rss",
    number: "03",
    title: "Notes & RSS Feeds",
    summary:
      "Keep your knowledge base and reading list together in one searchable, offline-capable workspace.",
    icon: BookOpen,
    items: [
      {
        name: "GFM Markdown with Offline Drafts",
        detail:
          "500ms autosave backed by an IndexedDB offline cache so you never lose a thought on flaky connections.",
      },
      {
        name: "Wiki-Links, Folders, Tags & Revisions",
        detail:
          "Connect ideas with [[Wiki-Links]] and automatic backlinks, organize by folder or tag, and restore any prior revision.",
      },
      {
        name: "Public Note Shares & .zip Portability",
        detail:
          "Publish read-only notes at /n/<token> and import or export your entire vault as standard Markdown or .zip archives.",
      },
      {
        name: "SSRF-Hardened RSS, Atom & JSON Reader",
        detail:
          "DNS-first private IP blocking on every redirect hop, HTML feed auto-discovery, ETag/304 conditional polling, and OPML 2.0 import/export.",
      },
      {
        name: "Readability Mode & One-Click Capture",
        detail:
          "Extract clean full-text articles, save RSS entries directly to Notes, convert emails to Notes, and jump anywhere with Cmd/Ctrl+K.",
      },
    ],
  },
  {
    id: "files-contacts",
    number: "04",
    title: "Files (Drive) & Contacts",
    summary:
      "Store files, browse existing server directories without copying, and keep a unified address book.",
    icon: HardDrive,
    items: [
      {
        name: "Managed Drive with Resumable Uploads",
        detail:
          "Chunked uploads, storage quotas, dedicated Email Attachments view, and recoverable Trash.",
      },
      {
        name: "Password-Protected & Expiring Shares",
        detail:
          "Share files externally via /s/<token> protected with Argon2id passwords and automatic expiration timestamps.",
      },
      {
        name: "Zero-Copy Server Folder Mount",
        detail:
          "Optionally expose an existing host directory via MOUNTED_DIR with strict realpath containment and direct mail attachment support.",
      },
      {
        name: "Unified Contacts & Sender Blocking",
        detail:
          "Auto-harvest contacts from mail, import/export vCard (.vcf) and Google CSV, view per-contact mail history, and block unwanted senders.",
      },
    ],
  },
  {
    id: "notifications-mobile",
    number: "05",
    title: "Built-In Notifications & Mobile",
    summary:
      "Native push alerts and daily briefings built right into the server—no Matrix bridges, Slack bots, or Pushover accounts.",
    icon: Bell,
    items: [
      {
        name: "Zero-Setup Web Push (VAPID)",
        detail:
          "Auto-generated, AES-256-GCM encrypted VAPID keys deliver instant browser and phone push notifications out of the box.",
      },
      {
        name: "8:00 AM Daily Morning Digest",
        detail:
          "Start each day with a concise summary of unread mail and upcoming schedule delivered at your configured local time.",
      },
      {
        name: "Smart Event Reminders",
        detail:
          "Automatic 2-hour, 30-minute, and 5-minute alerts for timed events while automatically skipping all-day banners.",
      },
      {
        name: "Installable PWA & Capacitor Mobile App",
        detail:
          "Offline Service Worker cache, unread app icon badges, and an optional Capacitor iOS/Android wrapper with QR code server pairing.",
      },
    ],
  },
  {
    id: "security-standards",
    number: "06",
    title: "Security, White-Label & Open Standards",
    summary:
      "Hardened defaults, zero paywalls on branding, and open protocols so your data is never trapped.",
    icon: ShieldCheck,
    items: [
      {
        name: "Modern Authentication",
        detail:
          "Argon2id password hashing, Passkeys (WebAuthn), TOTP 2FA with single-use recovery codes, step-up auth for sensitive actions, and scoped wg_... API keys.",
      },
      {
        name: "White-Label Branding Included",
        detail:
          "Customize app name, tagline, accent color, logo, and favicon with automatic Sharp icon generation and dynamic PWA manifests—free for everyone.",
      },
      {
        name: "Online SQLite Backups & Restore",
        detail:
          "Consistent SQLite WAL .backup() snapshots bundled with file blobs into downloadable .zip archives and step-up protected one-click restore.",
      },
      {
        name: "Native JMAP, CalDAV & CardDAV",
        detail:
          "Sync natively with Apple Mail, Calendar, Contacts, Thunderbird, and DAVx5 using standard .well-known discovery endpoints.",
      },
      {
        name: "MCP Server & Optional BYOK AI",
        detail:
          "Connect AI agents safely via the scoped JSON-RPC 2.0 MCP endpoint (/mcp) or bring your own API key for optional workspace assistance.",
      },
    ],
  },
];

const BENEFITS = [
  {
    metric: "1 container",
    label: "Replaces 6+ subscriptions",
    body: "Consolidate hosted email, calendar scheduling, note-taking, RSS reading, cloud storage, and notification relays into a single Docker image.",
  },
  {
    metric: "< 300 MB",
    label: "Idle memory footprint",
    body: "A single Node.js process with embedded SQLite WAL runs comfortably on a $5 VPS, a Raspberry Pi, or an existing home server.",
  },
  {
    metric: "100% yours",
    label: "No lock-in or telemetry",
    body: "Every byte lives in your volume as standard SQLite, Markdown, .ics, vCard, and raw files—accessible via JMAP, CalDAV, CardDAV, and MCP.",
  },
  {
    metric: "$0 paywall",
    label: "White-label by default",
    body: "Custom domains, logos, accent colors, public booking pages, passkeys, 2FA, and audit logs are unlocked from day one.",
  },
];

const COMPARISON_ROWS = [
  {
    category: "Monthly Cost (per user)",
    workgrid: "$0 software (runs on your own $5 VPS or home server)",
    cloud: "$45–$85/mo across Mail, Scheduling, Notes, RSS & Drive",
  },
  {
    category: "Infrastructure Footprint",
    workgrid: "1 Docker container + 1 SQLite WAL database",
    cloud: "6 separate accounts, logins, billing portals & silos",
  },
  {
    category: "Privacy & Security",
    workgrid: "Self-hosted, sandboxed HTML mail, Passkeys, AES-256-GCM at rest",
    cloud: "Third-party ad/AI scanning, fragmented 2FA policies",
  },
  {
    category: "Open Protocols",
    workgrid: "JMAP, CalDAV, CardDAV, .ics, OPML, Markdown, MCP",
    cloud: "Proprietary APIs and gated export formats",
  },
  {
    category: "White-Label Branding",
    workgrid: "Included free (logo, colors, booking & share pages)",
    cloud: "Locked behind Enterprise tiers",
  },
];

const DOCKER_SNIPPET = `docker compose up -d`;

const COMPOSE_EXAMPLE = `services:
  workgrid:
    image: ghcr.io/isaacdavid2012/workgrid:latest
    ports:
      - "127.0.0.1:3000:3000"
    environment:
      APP_URL: https://workspace.yourdomain.com
      MASTER_KEY: \${WORKGRID_MASTER_KEY}
    volumes:
      - workgrid_data:/data
    read_only: true
    restart: unless-stopped`;

export function MarketingClient({
  branding,
  isAuthenticated,
  needsSetup,
}: MarketingClientProps) {
  const [activePreview, setActivePreview] = useState<PreviewTab>("mail");
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [copiedCompose, setCopiedCompose] = useState(false);
  const [darkToggle, setDarkToggle] = useState<boolean | null>(null);

  const primaryHref = isAuthenticated ? "/mail" : needsSetup ? "/setup" : "/login";
  const primaryLabel = isAuthenticated
    ? "Open Workspace"
    : needsSetup
      ? "Run Setup Wizard"
      : "Sign In";

  async function copyText(text: string, which: "cmd" | "compose") {
    try {
      await navigator.clipboard.writeText(text);
      if (which === "cmd") {
        setCopiedCmd(true);
        setTimeout(() => setCopiedCmd(false), 2000);
      } else {
        setCopiedCompose(true);
        setTimeout(() => setCopiedCompose(false), 2000);
      }
    } catch {
      // Clipboard API may be unavailable on non-HTTPS LAN origins
    }
  }

  function toggleTheme() {
    const root = document.documentElement;
    const current = root.getAttribute("data-theme");
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const isCurrentlyDark = current === "dark" || (!current && prefersDark);
    const next = isCurrentlyDark ? "light" : "dark";
    root.setAttribute("data-theme", next);
    try {
      localStorage.setItem("wg_theme", next);
    } catch {
      // ignore
    }
    setDarkToggle(next === "dark");
  }

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--fg-primary)]">
      {/* Sticky Navigation */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link href="/welcome" className="flex items-center gap-2.5">
            {branding.hasLogo ? (
              <img
                src={`/api/branding/asset/logo?v=${branding.updatedAt}`}
                alt={branding.appName}
                className="h-8 w-auto object-contain"
              />
            ) : (
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent)] text-sm font-bold text-[var(--accent-fg)]">
                {(branding.appName[0] || "W").toUpperCase()}
              </span>
            )}
            <span className="text-base font-semibold tracking-tight">
              {branding.appName}
            </span>
          </Link>

          <nav className="hidden items-center gap-7 text-sm text-[var(--fg-muted)] md:flex">
            <a href="#benefits" className="transition hover:text-[var(--fg-primary)]">
              Benefits
            </a>
            <a href="#features" className="transition hover:text-[var(--fg-primary)]">
              Features
            </a>
            <a href="#compare" className="transition hover:text-[var(--fg-primary)]">
              Compare
            </a>
            <a href="#quickstart" className="transition hover:text-[var(--fg-primary)]">
              Quickstart
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--fg-muted)] transition hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
            >
              {darkToggle ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <Link
              href={primaryHref}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)]"
            >
              {primaryLabel}
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Hero Section */}
        <section className="border-b border-[var(--border-subtle)]">
          <div className="mx-auto grid max-w-6xl gap-12 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:items-center lg:py-24">
            <div className="lg:col-span-6">
              <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--fg-muted)]">
                <span className="h-2 w-2 rounded-full bg-[var(--success)]" />
                Self-hosted single container for Web and Phone
              </div>

              <h1 className="text-4xl font-bold leading-[1.08] tracking-[-0.035em] sm:text-5xl">
                One container. Your entire workspace.
              </h1>

              <p className="mt-5 max-w-xl text-base leading-relaxed text-[var(--fg-muted)] sm:text-lg">
                {branding.appName} brings Mail, Calendar, Public Booking, Notes, RSS Feeds,
                Drive, Contacts, and Push Notifications into a single lightweight Docker
                container—backed by SQLite WAL, open protocols, and full white-label control.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  href={primaryHref}
                  className="inline-flex items-center justify-center rounded-lg bg-[var(--accent)] px-5 py-3 text-sm font-medium text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)]"
                >
                  {primaryLabel}
                </Link>
                <a
                  href="#features"
                  className="inline-flex items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 py-3 text-sm font-medium text-[var(--fg-primary)] transition hover:bg-[var(--bg-elevated)]"
                >
                  Explore All Features
                </a>
              </div>

              {/* Copyable Quickstart Strip */}
              <div className="mt-8 flex max-w-md items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 font-mono text-xs sm:text-sm">
                <div className="flex items-center gap-2.5 overflow-x-auto">
                  <Terminal className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
                  <code className="text-[var(--fg-primary)]">{DOCKER_SNIPPET}</code>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(DOCKER_SNIPPET, "cmd")}
                  className="ml-3 inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-sans font-medium text-[var(--fg-muted)] transition hover:text-[var(--fg-primary)]"
                >
                  {copiedCmd ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Interactive Workspace Preview Frame */}
            <div className="lg:col-span-6">
              <div className="overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-xl">
                {/* Window Chrome */}
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
                  </div>
                  <div className="flex items-center gap-1 rounded-md bg-[var(--bg-surface)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--fg-muted)]">
                    <Lock className="h-3 w-3 text-[var(--success)]" />
                    workspace.yourdomain.com
                  </div>
                  <div className="flex items-center gap-1 text-[11px] text-[var(--fg-muted)]">
                    <Search className="h-3.5 w-3.5" />
                    <kbd className="rounded border border-[var(--border-subtle)] px-1 font-mono text-[10px]">
                      ⌘K
                    </kbd>
                  </div>
                </div>

                {/* Preview Module Tabs */}
                <div className="grid grid-cols-4 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium">
                  {(
                    [
                      { id: "mail", label: "Mail", icon: Mail },
                      { id: "calendar", label: "Booking", icon: Calendar },
                      { id: "notes", label: "Notes", icon: BookOpen },
                      { id: "files", label: "Drive", icon: FolderOpen },
                    ] as const
                  ).map((tab) => {
                    const Icon = tab.icon;
                    const active = activePreview === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActivePreview(tab.id)}
                        className={`flex items-center justify-center gap-1.5 border-b-2 px-3 py-2.5 transition ${
                          active
                            ? "border-[var(--accent)] bg-[var(--bg-surface)] text-[var(--fg-primary)]"
                            : "border-transparent text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Preview Body */}
                <div className="min-h-[300px] p-5">
                  {activePreview === "mail" && (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                        <div>
                          <p className="text-sm font-semibold">
                            Q4 Infrastructure Renewal — Signed Invoice
                          </p>
                          <p className="text-xs text-[var(--fg-muted)]">
                            billing@vendor.example → ops+billing@yourdomain.com
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 font-mono text-[11px]">
                          <span className="rounded bg-[var(--success-soft)] px-2 py-0.5 text-[var(--success)]">
                            SPF pass
                          </span>
                          <span className="rounded bg-[var(--success-soft)] px-2 py-0.5 text-[var(--success)]">
                            DKIM pass
                          </span>
                          <span className="rounded bg-[var(--success-soft)] px-2 py-0.5 text-[var(--success)]">
                            DMARC pass
                          </span>
                        </div>
                      </div>
                      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--fg-muted)]">
                        Remote tracking images blocked by default in sandboxed viewer.
                      </div>
                      <p className="text-sm leading-relaxed text-[var(--fg-primary)]">
                        Hi team, attached is the PDF receipt for this quarter. You can also
                        save this thread straight into your Notes vault or archive the
                        attachment in Drive.
                      </p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium">
                          invoice-q4.pdf (148 KB)
                        </span>
                        <span className="rounded-md bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-medium text-[var(--accent)]">
                          Save to Notes
                        </span>
                      </div>
                    </div>
                  )}

                  {activePreview === "calendar" && (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
                        <div>
                          <p className="text-sm font-semibold">
                            30-Min Architecture Review
                          </p>
                          <p className="font-mono text-xs text-[var(--fg-muted)]">
                            /book/architecture-review
                          </p>
                        </div>
                        <span className="rounded-md bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-medium text-[var(--accent)]">
                          Double-book safe
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {["09:30 AM", "11:00 AM", "02:00 PM", "03:30 PM", "04:15 PM", "05:00 PM"].map(
                          (slot, idx) => (
                            <div
                              key={slot}
                              className={`rounded-lg border px-3 py-2 text-center font-mono text-xs ${
                                idx === 1
                                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)] font-semibold"
                                  : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--fg-primary)]"
                              }`}
                            >
                              {slot}
                            </div>
                          ),
                        )}
                      </div>
                      <p className="text-xs text-[var(--fg-muted)]">
                        Atomic SQLite IMMEDIATE transaction prevents overlapping bookings.
                        Reminders fire automatically at 2h, 30m, and 5m via built-in Web Push.
                      </p>
                    </div>
                  )}

                  {activePreview === "notes" && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
                        <p className="text-sm font-semibold">Homelab Migration Plan.md</p>
                        <span className="font-mono text-[11px] text-[var(--success)]">
                          Saved offline + synced
                        </span>
                      </div>
                      <div className="space-y-2 font-mono text-xs leading-relaxed text-[var(--fg-primary)]">
                        <p className="text-[var(--fg-muted)]"># Cutover Checklist</p>
                        <p>- [x] Export Google Calendar (.ics) and import to Calendar</p>
                        <p>- [x] Point MX records to Cloudflare Email Worker</p>
                        <p>
                          - [ ] Link runbook{" "}
                          <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[var(--accent)]">
                            [[Backup Verification]]
                          </span>
                        </p>
                      </div>
                      <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3 text-xs text-[var(--fg-muted)]">
                        <span>2 backlinks detected</span>
                        <span className="font-mono">/n/share-token</span>
                      </div>
                    </div>
                  )}

                  {activePreview === "files" && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
                        <p className="text-sm font-semibold">Drive & Mounted Storage</p>
                        <span className="font-mono text-[11px] text-[var(--fg-muted)]">
                          MOUNTED_DIR active
                        </span>
                      </div>
                      <div className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs">
                        <div className="flex items-center justify-between px-3 py-2.5">
                          <span className="font-medium">Design-Specs-2026.zip</span>
                          <span className="rounded bg-[var(--accent-soft)] px-2 py-0.5 text-[var(--accent)]">
                            Argon2id link
                          </span>
                        </div>
                        <div className="flex items-center justify-between px-3 py-2.5">
                          <span className="font-medium">/mnt/archive/contracts/</span>
                          <span className="font-mono text-[var(--fg-muted)]">Zero-copy</span>
                        </div>
                        <div className="flex items-center justify-between px-3 py-2.5">
                          <span className="font-medium">Email Attachments</span>
                          <span className="font-mono text-[var(--fg-muted)]">Indexed</span>
                        </div>
                      </div>
                      <p className="text-xs text-[var(--fg-muted)]">
                        Chunked resumable uploads, quota enforcement, and one-click SQLite +
                        blob backup archives.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Benefits Ledger */}
        <section id="benefits" className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-bold tracking-[-0.025em] sm:text-3xl">
                Why teams and individuals switch to {branding.appName}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[var(--fg-muted)] sm:text-base">
                Built from scratch to eliminate SaaS sprawl without forcing you to maintain a
                dozen fragile microservices.
              </p>
            </div>

            <div className="mt-10 grid gap-8 border-t border-[var(--border-subtle)] pt-8 sm:grid-cols-2 lg:grid-cols-4">
              {BENEFITS.map((item) => (
                <div key={item.label} className="space-y-2">
                  <p className="font-mono text-2xl font-bold tracking-tight text-[var(--accent)]">
                    {item.metric}
                  </p>
                  <h3 className="text-base font-semibold">{item.label}</h3>
                  <p className="text-sm leading-relaxed text-[var(--fg-muted)]">
                    {item.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Full Feature Directory */}
        <section id="features" className="border-b border-[var(--border-subtle)]">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="max-w-2xl">
                <h2 className="text-2xl font-bold tracking-[-0.025em] sm:text-3xl">
                  Everything included in one deployment
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-[var(--fg-muted)] sm:text-base">
                  Six integrated workspaces plus open protocol servers, all sharing one login,
                  one search index, and one backup file.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-xs font-mono text-[var(--fg-muted)]">
                <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1">
                  JMAP
                </span>
                <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1">
                  CalDAV
                </span>
                <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1">
                  CardDAV
                </span>
                <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1">
                  MCP
                </span>
                <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1">
                  PWA
                </span>
              </div>
            </div>

            <div className="mt-12 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
              {FEATURE_GROUPS.map((group) => {
                const Icon = group.icon;
                return (
                  <div
                    key={group.id}
                    id={group.id}
                    className="grid gap-8 py-12 lg:grid-cols-12"
                  >
                    <div className="lg:col-span-4">
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent)]">
                          <Icon className="h-5 w-5" />
                        </span>
                        <span className="font-mono text-xs font-semibold text-[var(--fg-muted)]">
                          {group.number}
                        </span>
                      </div>
                      <h3 className="mt-4 text-xl font-bold tracking-tight">
                        {group.title}
                      </h3>
                      <p className="mt-2 text-sm leading-relaxed text-[var(--fg-muted)]">
                        {group.summary}
                      </p>
                    </div>

                    <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:col-span-8">
                      {group.items.map((feature) => (
                        <div key={feature.name} className="space-y-1.5">
                          <h4 className="flex items-start gap-2 text-sm font-semibold text-[var(--fg-primary)]">
                            <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
                            <span>{feature.name}</span>
                          </h4>
                          <p className="pl-6 text-sm leading-relaxed text-[var(--fg-muted)]">
                            {feature.detail}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Architecture Highlights Row */}
        <section className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              <div className="flex items-start gap-3.5">
                <Database className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                <div>
                  <h3 className="text-sm font-semibold">SQLite WAL + FTS5</h3>
                  <p className="mt-1 text-sm text-[var(--fg-muted)]">
                    Zero external Postgres, Redis, or Elasticsearch containers to tune.
                    Forward-only migrations take an automatic backup before applying.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3.5">
                <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                <div>
                  <h3 className="text-sm font-semibold">Web PWA + Native Mobile</h3>
                  <p className="mt-1 text-sm text-[var(--fg-muted)]">
                    Install straight to your phone home screen or build the included
                    Capacitor iOS/Android wrapper with instant QR pairing.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3.5">
                <Palette className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                <div>
                  <h3 className="text-sm font-semibold">Instant White-Label</h3>
                  <p className="mt-1 text-sm text-[var(--fg-muted)]">
                    Upload your logo and pick an accent color once; login, booking pages,
                    share links, favicons, and PWA icons update automatically.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3.5">
                <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                <div>
                  <h3 className="text-sm font-semibold">Hardened by Default</h3>
                  <p className="mt-1 text-sm text-[var(--fg-muted)]">
                    Read-only container root filesystem, non-root execution, strict CSP,
                    CSRF origin checks, rate limiting, and full audit logging.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3.5">
                <Globe className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                <div>
                  <h3 className="text-sm font-semibold">Works With Native Apps</h3>
                  <p className="mt-1 text-sm text-[var(--fg-muted)]">
                    Connect Apple Calendar, Contacts, Thunderbird, or any JMAP client via
                    built-in standard discovery endpoints.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3.5">
                <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                <div>
                  <h3 className="text-sm font-semibold">Agent & AI Ready</h3>
                  <p className="mt-1 text-sm text-[var(--fg-muted)]">
                    Expose scoped tools to AI assistants through the built-in MCP server or
                    enable optional BYOK AI assistance when you want it.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Comparison Table */}
        <section id="compare" className="border-b border-[var(--border-subtle)]">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
            <h2 className="text-2xl font-bold tracking-[-0.025em] sm:text-3xl">
              {branding.appName} vs. a fragmented cloud stack
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-[var(--fg-muted)] sm:text-base">
              Keep the convenience of modern cloud apps without paying per-seat across half a
              dozen disconnected vendors.
            </p>

            <div className="mt-8 overflow-x-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                    <th className="px-5 py-3.5 font-semibold text-[var(--fg-muted)]">
                      Dimension
                    </th>
                    <th className="px-5 py-3.5 font-semibold text-[var(--accent)]">
                      {branding.appName}
                    </th>
                    <th className="px-5 py-3.5 font-semibold text-[var(--fg-muted)]">
                      Typical 6-App Cloud Stack
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {COMPARISON_ROWS.map((row) => (
                    <tr key={row.category}>
                      <td className="px-5 py-4 font-medium">{row.category}</td>
                      <td className="px-5 py-4 text-[var(--fg-primary)]">{row.workgrid}</td>
                      <td className="px-5 py-4 text-[var(--fg-muted)]">{row.cloud}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Quickstart & Final CTA */}
        <section id="quickstart" className="bg-[var(--bg-surface)]">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:items-center sm:py-20">
            <div className="lg:col-span-5">
              <div className="mb-3 inline-flex items-center gap-2 text-xs font-mono text-[var(--accent)]">
                <Server className="h-4 w-4" />
                Single-file deployment
              </div>
              <h2 className="text-2xl font-bold tracking-[-0.025em] sm:text-3xl">
                Up and running in under a minute
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[var(--fg-muted)] sm:text-base">
                Start the container, visit the built-in setup wizard to create your admin
                account and branding, and connect your domain when ready.
              </p>

              <div className="mt-7 flex flex-wrap gap-3">
                <Link
                  href={primaryHref}
                  className="inline-flex items-center justify-center rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)]"
                >
                  {primaryLabel}
                </Link>
                {!isAuthenticated && !needsSetup && (
                  <Link
                    href="/login"
                    className="inline-flex items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-5 py-2.5 text-sm font-medium text-[var(--fg-primary)] transition hover:bg-[var(--bg-elevated)]"
                  >
                    Sign in with Passkey
                  </Link>
                )}
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-canvas)]">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5">
                  <span className="font-mono text-xs text-[var(--fg-muted)]">
                    docker-compose.yml
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(COMPOSE_EXAMPLE, "compose")}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--fg-muted)] transition hover:text-[var(--fg-primary)]"
                  >
                    {copiedCompose ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy YAML
                      </>
                    )}
                  </button>
                </div>
                <pre className="overflow-x-auto p-5 font-mono text-xs leading-relaxed text-[var(--fg-primary)] sm:text-[13px]">
                  <code>{COMPOSE_EXAMPLE}</code>
                </pre>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 py-8 text-xs text-[var(--fg-muted)] sm:flex-row sm:items-center sm:px-6">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[var(--fg-primary)]">
              {branding.appName}
            </span>
            <span>— Self-hosted workspace</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <a href="#benefits" className="hover:text-[var(--fg-primary)]">
              Benefits
            </a>
            <a href="#features" className="hover:text-[var(--fg-primary)]">
              Features
            </a>
            <a href="#quickstart" className="hover:text-[var(--fg-primary)]">
              Quickstart
            </a>
            <Link href={primaryHref} className="hover:text-[var(--fg-primary)]">
              {primaryLabel}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
