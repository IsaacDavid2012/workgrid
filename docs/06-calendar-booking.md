# 06 — Calendar & Booking Specification

## 1. Calendar Features
- **Views:** Agenda (mobile default), Day, Week, Month.
- **Events:** Title, description, location (auto-detects Meet/Zoom URLs), start/end timestamps, all-day flag, IANA time zone, color tag, attendees, multiple reminder offsets (default `[120, 30, 5]` minutes before).
- **Recurrence (`RRULE`):** Standard RFC 5545 recurrence (`DAILY`, `WEEKLY` with `BYDAY`, `MONTHLY` by date or nth-weekday, `YEARLY`, `INTERVAL`, `UNTIL`, `COUNT`, `EXDATE`, plus single-occurrence overrides via `calendar_event_overrides`).
- **Server-side occurrence expansion:** `GET /api/v1/calendar/events?start=&end=&expand=true` returns sorted concrete occurrences in the requested time zone so web, phone PWA, and notification loops all see identical times.

## 2. Invitations & iCalendar Interop
- **Sending invites:** Adding attendees to an event generates a valid RFC 5545 `METHOD:REQUEST` `.ics` attachment and sends via the user's mailbox; edits increment `SEQUENCE`; deletions send `METHOD:CANCEL`.
- **Receiving invites:** Inbound `.ics` attachments show an inline **Accept / Tentative / Decline** banner in the email viewer and automatically sync to the calendar.
- **Google Calendar Import:** Idempotent `.ics` importer (`POST /api/v1/calendar/import`) keyed by `(user_id, ical_uid, recurrence_ms)` so re-importing updated exports never duplicates events.
- **Subscribable Feed:** Per-user secret token URL (`/api/v1/calendar/feed/<token>.ics`) for one-way viewing in Apple Calendar, Outlook, or Google Calendar.

## 3. Public Booking Pages (`/book/<slug>`)
- **Event Types:** Name, URL slug, duration (15/30/45/60/90 min), location/link, weekly availability windows (e.g. Mon–Fri 09:00–17:00), buffer before/after meetings, minimum notice (e.g. 2 hours), max advance window (e.g. 60 days), daily booking limit, on/off toggle.
- **Slot Engine:**
  - Computes free slots in 15-minute increments by subtracting existing calendar events + buffers.
  - Prevents double-booking with an atomic DB transaction check on `POST /api/v1/public/book/:slug`.
- **Guest Flow:**
  - Guest picks date & time in their own detected timezone, enters name, email, optional notes.
  - Creates calendar event, emails `.ics` confirmation + reschedule/cancel link (signed `cancel_token`) to guest, and sends instant Web Push notification to host.
- **Branding:** Public booking pages automatically use your configured **Brand Name, Logo, and Accent Color**.
