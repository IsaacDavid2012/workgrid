# 10 — Web UI, UX & White-Label Branding

## 1. Unified App Shell (Web & Responsive)
- **Desktop (`>= 1024px`):**
  - Compact left icon rail (**Mail**, **Calendar**, **Notes**, **RSS**, **Files**, **Contacts**, **Admin**), collapsible secondary sidebar (folders/feeds/calendars), and crisp split-pane list + detail view.
  - Global **Command Palette (`⌘K` / `Ctrl+K`)** searching across Mail, Notes, RSS, Calendar, Contacts, and Files + quick actions (*New Email*, *New Note*, *New Event*, *Add Feed*).
- **Tablet & Phone (`< 1024px`):**
  - Clean bottom navigation bar (5 primary tabs: **Mail**, **Calendar**, **Notes**, **RSS**, **More** [Files, Contacts, Settings]).
  - Full-width single-pane list → detail navigation with native-feeling swipe gestures (swipe to archive/delete email, swipe to mark RSS read/star) and floating primary action button (Compose / New Note / New Event).

## 2. Visual Direction & Design System
- **Token-first styling:** Semantic CSS variables (`--bg-canvas`, `--bg-surface`, `--fg-primary`, `--fg-muted`, `--accent`, `--border-subtle`) with automatic **Light** and **Dark** themes (plus **Sepia** option in RSS/Notes reader).
- **No hardcoded brand colors:** The primary `--accent` color and derived hover/tint shades are computed dynamically from the admin's chosen brand color.
- **Keyboard-first power use:** `j`/`k` navigate list, `e` archive, `#` delete, `c` compose, `r` reply, `/` focus search, `g i` go to inbox, `g c` calendar, `g n` notes, `g r` RSS.

## 3. White-Label Branding (Built-In, Zero License Gates)
Configurable in **Admin → Branding** (or pre-seeded via `/data/branding.json` / env vars):
- **App Name** (shown in `<title>`, login screen, PWA manifest `name`/`short_name`, booking pages, share pages, and notification titles).
- **Tagline** (shown on login and public booking pages).
- **Logos:** Light-mode logo, dark-mode logo, and square app icon (auto-generates `192x192`, `512x512`, `apple-touch-icon`, and `favicon.ico` for the PWA manifest!).
- **Accent Color:** Pick any hex color; contrast ratio is validated automatically for accessible button text.
- **Custom Footer / Support Link** for teams and resellers.
