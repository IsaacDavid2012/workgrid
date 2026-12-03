"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  Calendar,
  FileText,
  FolderOpen,
  KeyRound,
  LogOut,
  Mail,
  Moon,
  MoreHorizontal,
  Palette,
  Rss,
  Search,
  Shield,
  Sun,
  Users,
  X,
} from "lucide-react";
import type { BrandingPublic } from "@/modules/branding/service";
import { CommandPalette } from "./CommandPalette";
import { NotificationBell } from "./NotificationBell";

interface ShellUser {
  id: string;
  email: string;
  displayName: string;
  role: "admin" | "user";
}

const PRIMARY_NAV = [
  { href: "/mail", label: "Mail", icon: Mail },
  { href: "/calendar", label: "Calendar", icon: Calendar },
  { href: "/notes", label: "Notes", icon: FileText },
  { href: "/rss", label: "RSS", icon: Rss },
  { href: "/files", label: "Files", icon: FolderOpen },
  { href: "/contacts", label: "Contacts", icon: Users },
];

export function AppShell({
  user,
  branding,
  children,
}: {
  user: ShellUser;
  branding: BrandingPublic;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [wsConnected, setWsConnected] = useState(false);
  const gChordRef = useRef<number>(0);

  useEffect(() => {
    const attr = document.documentElement.getAttribute("data-theme");
    if (attr === "dark" || attr === "light") {
      setTheme(attr);
    } else if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
      setTheme("dark");
    }
  }, []);

  // Connect authenticated WebSocket /api/ws for live updates
  useEffect(() => {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/api/ws`);
    ws.onopen = () => setWsConnected(true);
    ws.onclose = () => setWsConnected(false);
    ws.onerror = () => setWsConnected(false);
    return () => ws.close();
  }, []);

  // Global keyboard shortcuts: Cmd/Ctrl+K and g+i / g+c / g+n / g+r
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      const now = Date.now();
      if (e.key === "g") {
        gChordRef.current = now;
        return;
      }
      if (now - gChordRef.current < 800) {
        gChordRef.current = 0;
        if (e.key === "i") router.push("/mail");
        else if (e.key === "c") router.push("/calendar");
        else if (e.key === "n") router.push("/notes");
        else if (e.key === "r") router.push("/rss");
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [router]);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("wg_theme", next);
    } catch {
      // ignore storage errors
    }
  }

  async function handleLogout() {
    await fetch("/api/v1/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const isAdmin = user.role === "admin";
  const currentTitle =
    PRIMARY_NAV.find((item) => pathname.startsWith(item.href))?.label ??
    (pathname.startsWith("/settings")
      ? "Security"
      : pathname.startsWith("/admin/branding")
        ? "Branding"
        : pathname.startsWith("/admin/audit")
          ? "Audit & Jobs"
          : branding.appName);

  return (
    <div className="flex min-h-dvh bg-[var(--bg-canvas)] text-[var(--fg-primary)]">
      {/* Desktop Icon Rail (>= 1024px) */}
      <aside className="hidden lg:flex lg:w-16 lg:flex-col lg:items-center lg:justify-between lg:border-r lg:border-[var(--border-subtle)] lg:bg-[var(--bg-surface)] lg:py-3">
        <div className="flex flex-col items-center gap-2">
          <Link
            href="/mail"
            title={branding.appName}
            className="mb-2 flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--accent)] text-sm font-bold text-[var(--accent-fg)] shadow-sm"
          >
            {branding.hasIcon ? (
              <img
                src={`/api/branding/asset/icon-192?v=${branding.updatedAt}`}
                alt={branding.appName}
                className="h-full w-full object-cover"
              />
            ) : (
              (branding.appName[0] || "W").toUpperCase()
            )}
          </Link>

          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                aria-label={item.label}
                className={`flex h-10 w-10 items-center justify-center rounded-xl transition ${
                  active
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)]"
                }`}
              >
                <Icon className="h-5 w-5" />
              </Link>
            );
          })}
        </div>

        <div className="flex flex-col items-center gap-2">
          <Link
            href="/settings/security"
            title="Security Settings"
            aria-label="Security Settings"
            className={`flex h-10 w-10 items-center justify-center rounded-xl transition ${
              pathname.startsWith("/settings")
                ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                : "text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)]"
            }`}
          >
            <Shield className="h-5 w-5" />
          </Link>

          {isAdmin && (
            <>
              <Link
                href="/admin/integrations"
                title="Admin: API Keys & Integrations"
                aria-label="Admin API Keys and Integrations"
                className={`flex h-10 w-10 items-center justify-center rounded-xl transition ${
                  pathname.startsWith("/admin/integrations")
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)]"
                }`}
              >
                <KeyRound className="h-5 w-5" />
              </Link>
              <Link
                href="/admin/branding"
                title="Admin: Branding"
                aria-label="Admin Branding"
                className={`flex h-10 w-10 items-center justify-center rounded-xl transition ${
                  pathname.startsWith("/admin/branding")
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)]"
                }`}
              >
                <Palette className="h-5 w-5" />
              </Link>
              <Link
                href="/admin/audit"
                title="Admin: Audit & Jobs"
                aria-label="Admin Audit Logs"
                className={`flex h-10 w-10 items-center justify-center rounded-xl transition ${
                  pathname.startsWith("/admin/audit")
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)]"
                }`}
              >
                <Activity className="h-5 w-5" />
              </Link>
            </>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            title="Toggle Light / Dark Theme"
            aria-label="Toggle Theme"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--fg-muted)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)]"
          >
            {theme === "dark" ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>

          <button
            type="button"
            onClick={handleLogout}
            title="Sign Out"
            aria-label="Sign Out"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--fg-muted)] transition hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
          >
            <LogOut className="h-5 w-5" />
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-4 backdrop-blur">
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-semibold tracking-tight lg:hidden">
              {branding.appName}
            </span>
            <span className="hidden text-sm font-semibold tracking-tight lg:inline">
              {currentTitle}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              title="Search (⌘K)"
              aria-label="Open search palette"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--fg-muted)] transition hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)]"
            >
              <Search className="h-4 w-4" />
            </button>

            <NotificationBell />

            <span
              title={wsConnected ? "Live sync connected" : "Reconnecting..."}
              className="flex items-center gap-1.5 text-xs text-[var(--fg-muted)]"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  wsConnected ? "bg-[var(--success)]" : "bg-[var(--border-strong)]"
                }`}
              />
              <span className="hidden sm:inline">{wsConnected ? "Live" : "Offline"}</span>
            </span>

            <div className="flex items-center gap-2 text-xs">
              <span className="hidden font-medium sm:inline">{user.displayName}</span>
              <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                {user.role}
              </span>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 pb-24 lg:p-6 lg:pb-6">{children}</main>

        {branding.footerText && (
          <footer className="hidden border-t border-[var(--border-subtle)] px-6 py-2.5 text-xs text-[var(--fg-muted)] lg:flex lg:items-center lg:justify-between">
            <span>{branding.footerText}</span>
            {branding.supportUrl && (
              <a
                href={branding.supportUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--accent)] hover:underline"
              >
                Support
              </a>
            )}
          </footer>
        )}
      </div>

      {/* Mobile Bottom Tab Bar (< 1024px) */}
      <nav
        aria-label="Primary navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur lg:hidden"
      >
        {PRIMARY_NAV.slice(0, 4).map((item) => {
          const Icon = item.icon;
          const active = pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center gap-0.5 rounded-lg px-3 py-1 text-[11px] font-medium ${
                active ? "text-[var(--accent)]" : "text-[var(--fg-muted)]"
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{item.label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          className="flex flex-col items-center gap-0.5 rounded-lg px-3 py-1 text-[11px] font-medium text-[var(--fg-muted)]"
        >
          <MoreHorizontal className="h-5 w-5" />
          <span>More</span>
        </button>
      </nav>

      {/* Mobile More Drawer */}
      {moreOpen && (
        <div
          className="fixed inset-0 z-40 flex items-end bg-black/50 lg:hidden"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="w-full rounded-t-2xl border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-semibold">{branding.appName}</span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="rounded-lg p-1 text-[var(--fg-muted)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Link
                href="/files"
                onClick={() => setMoreOpen(false)}
                className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] p-3 text-sm"
              >
                <FolderOpen className="h-4 w-4 text-[var(--accent)]" />
                Files
              </Link>
              <Link
                href="/contacts"
                onClick={() => setMoreOpen(false)}
                className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] p-3 text-sm"
              >
                <Users className="h-4 w-4 text-[var(--accent)]" />
                Contacts
              </Link>
              <Link
                href="/settings/security"
                onClick={() => setMoreOpen(false)}
                className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] p-3 text-sm"
              >
                <Shield className="h-4 w-4 text-[var(--accent)]" />
                Security
              </Link>
              {isAdmin && (
                <>
                  <Link
                    href="/admin/integrations"
                    onClick={() => setMoreOpen(false)}
                    className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] p-3 text-sm"
                  >
                    <KeyRound className="h-4 w-4 text-[var(--accent)]" />
                    API Keys
                  </Link>
                  <Link
                    href="/admin/branding"
                    onClick={() => setMoreOpen(false)}
                    className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] p-3 text-sm"
                  >
                    <Palette className="h-4 w-4 text-[var(--accent)]" />
                    Branding
                  </Link>
                  <Link
                    href="/admin/audit"
                    onClick={() => setMoreOpen(false)}
                    className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] p-3 text-sm"
                  >
                    <Activity className="h-4 w-4 text-[var(--accent)]" />
                    Audit & Jobs
                  </Link>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  toggleTheme();
                  setMoreOpen(false);
                }}
                className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] p-3 text-left text-sm"
              >
                {theme === "dark" ? (
                  <Sun className="h-4 w-4 text-[var(--accent)]" />
                ) : (
                  <Moon className="h-4 w-4 text-[var(--accent)]" />
                )}
                {theme === "dark" ? "Light Theme" : "Dark Theme"}
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] p-3 text-left text-sm text-[var(--danger)]"
              >
                <LogOut className="h-4 w-4" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        isAdmin={isAdmin}
      />
    </div>
  );
}
