# Prompt 02 — Calendar, Booking Pages & Built-In Notifications

Copy and paste into your coding agent after Phase 1 passes:

```text
Read docs/03-data-model.md, docs/04-api-spec.md, docs/06-calendar-booking.md, and docs/12-notifications.md.
Implement Phase 2 (Calendar, Booking & Native Notifications) inside `/jarvis/ccsecosys/gsystem`:

1. Add Drizzle schema + migrations for `calendar_events`, `calendar_event_overrides`, `booking_types`, `bookings`, `push_subscriptions`, `notification_prefs`, and `notifications`.
2. Implement Calendar backend & UI:
   - Full RFC 5545 `RRULE` recurrence engine with `EXDATE` and single-occurrence overrides; `GET /api/v1/calendar/events?start=&end=&expand=true` returns sorted concrete occurrences in the requested IANA time zone.
   - Responsive Calendar views: Agenda (default on phone), Day, Week, Month.
   - `.ics` email invitations (`METHOD:REQUEST` / `METHOD:CANCEL`) + inline Accept/Tentative/Decline banner on incoming `.ics` emails.
   - Idempotent Google Calendar `.ics` importer (`POST /api/v1/calendar/import`) keyed by `(user_id, ical_uid, recurrence_ms)` and read-only subscribable feed (`/api/v1/calendar/feed/:token.ics`).
3. Implement Public Booking Pages (`/book/<slug>`):
   - Branded with the instance's custom Brand Name, Logo, and Accent Color.
   - Availability slot calculator (15-min increments, buffers, min notice, max days ahead) with atomic double-booking prevention, guest timezone detection, confirmation `.ics` email, and signed cancel link.
4. Implement Built-In Notifications (NO external chat/Matrix needed):
   - Auto-generate & persist VAPID keys on first boot; implement `web-push` delivery + Service Worker `push` / `notificationclick` handlers + Notification Center bell.
   - Scheduler loop (every 30s):
     - **Daily Morning Digest** at user's configured time (default `08:00` in user's timezone): today's events (all-day + timed) + unread emails, deduplicated per date.
     - **Event Proximity Reminders** at configurable offsets (default **2 hours**, **30 minutes**, **5 minutes** before timed events), skipping midnight-to-midnight all-day events by default, deduplicated via `notifications.dedupe_key`.
     - Instant push on new inbox email and new public booking.
5. Write tests covering RRULE expansion across DST, idempotent `.ics` re-import, concurrent booking race prevention, and digest/reminder deduplication.
```
