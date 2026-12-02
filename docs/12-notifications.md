# 12 — Built-In Notifications, Daily Digest & Reminders

No Matrix or third-party chat servers are needed. Every notification is handled natively inside the single container via **In-App Bell + WebSocket (`/api/ws`) + Web Push (VAPID)** (and optional email fallback).

## 1. Notification Channels
- **In-App Live Feed:** Stored in `notifications` table and pushed instantly over `/api/ws`.
- **Phone & Desktop Web Push (VAPID):**
  - Auto-generates VAPID keypair on first boot if unset (saved encrypted in DB / `/data`), so self-hosters don't even have to run a CLI generator!
  - Works on Android Chrome, desktop Chrome/Edge/Firefox, and iOS 16.4+ when added to Home Screen.
  - Clicking a push notification deep-links directly to `/mail/<id>`, `/calendar?date=...`, or `/notifications`.

## 2. Built-In Notification Types
1. **New Incoming Email:** Fires immediately for `verdict === "inbox"` mail (never for spam/trash); shows sender + subject.
2. **Daily Morning Digest (default `08:00` in user's timezone):**
   - Configurable time & timezone in **Settings → Notifications**.
   - Includes **Today's Events & Booked Appointments** (both all-day and timed) + **Unread Email summary** (count + top unread subjects).
   - Delivered as a push notification + pinned daily brief card in the Notification Center (with optional morning email copy).
   - Deduplicated per `(user_id, YYYY-MM-DD)` so container restarts never send duplicates.
3. **Calendar Event Proximity Reminders (default `2 hours`, `30 minutes`, `5 minutes` before):**
   - Evaluated every 30 seconds by the in-process scheduler against expanded recurring occurrences.
   - Customizable globally in user preferences AND overridable per event.
   - Skips midnight-to-midnight all-day events by default (`skip_all_day_reminders = true`) so all-day items don't fire at 22:00 / 23:30 / 23:55 (they appear in the 8:00 AM digest instead).
   - Deduplicated via `notifications.dedupe_key = "evt:<event_id>:<occ_start_ms>:<offset_min>"`.
4. **New Booking Alert:** Instant push notification when a guest books a slot on your public booking page.
5. **RSS Keyword/VIP Alerts (optional):** Optional push alert only for starred/VIP feeds (disabled by default so RSS stays calm).
