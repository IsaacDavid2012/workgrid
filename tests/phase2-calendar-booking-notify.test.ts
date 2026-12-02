import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetConfigForTests } from "@/lib/config";
import { closeDb, getDb } from "@/db/index";
import { runMigrations } from "@/db/migrate";
import { calendarEvents, notifications, users } from "@/db/schema";
import { rateLimiter } from "@/lib/rate-limit";
import { ensureBrandingInitialized } from "@/modules/branding/service";
import { listExpandedEventsForUser } from "@/modules/calendar/recurrence";
import { importIcsForUser } from "@/modules/calendar/ics";
import { getWallClockParts, wallClockToUtcMs } from "@/modules/calendar/tz";
import {
  cancelPublicBooking,
  computeAvailableSlots,
  createPublicBooking,
} from "@/modules/booking/service";
import { ensureVapidKeys, resetVapidCacheForTests } from "@/modules/notifications/vapid";
import { runNotificationSchedulerTick } from "@/modules/notifications/scheduler";

import { POST as completeSetup } from "@/app/api/v1/setup/complete/route";
import { POST as createEvent } from "@/app/api/v1/calendar/events/route";
import { PATCH as patchEvent } from "@/app/api/v1/calendar/events/[id]/route";
import { GET as getFeed } from "@/app/api/v1/calendar/feed/[token]/route";
import { POST as createBookingType } from "@/app/api/v1/booking-types/route";
import { GET as getNotificationPrefs } from "@/app/api/v1/notifications/prefs/route";

const ORIGIN = "http://localhost:3000";
let tmpDir: string;

function extractCookie(res: Response): string {
  const setCookie = res.headers.get("set-cookie");
  if (!setCookie) throw new Error("Expected Set-Cookie header");
  return setCookie.split(";")[0]!;
}

function makeReq(
  urlPath: string,
  options: { method?: string; body?: unknown; cookie?: string } = {},
): Request {
  const headers = new Headers({ origin: ORIGIN });
  if (options.body !== undefined) headers.set("content-type", "application/json");
  if (options.cookie) headers.set("cookie", options.cookie);
  return new Request(`${ORIGIN}${urlPath}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "workgrid-cal-test-"));
  process.env.DATA_DIR = tmpDir;
  process.env.APP_URL = ORIGIN;
  process.env.ENCRYPTION_KEY = "c".repeat(64);
  resetConfigForTests();
  resetVapidCacheForTests();
  await runMigrations();
  ensureBrandingInitialized();
});

beforeEach(() => {
  rateLimiter.clear();
});

afterAll(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("Phase 2: Calendar RRULE/DST, .ics Import/Feed, Booking Races & Notifications", () => {
  let adminCookie = "";
  let userId = "";

  it("sets up user in America/New_York and auto-generates persistent VAPID keys", async () => {
    const setupRes = await completeSetup(
      makeReq("/api/v1/setup/complete", {
        method: "POST",
        body: {
          email: "cal@workgrid.test",
          displayName: "Cal Host",
          password: "CalendarPassword!2026",
          timeZone: "America/New_York",
        },
      }),
    );
    expect(setupRes.status).toBe(201);
    adminCookie = extractCookie(setupRes);
    const data = await setupRes.json();
    userId = data.user.id;

    const vapid1 = ensureVapidKeys();
    expect(vapid1.publicKey.length).toBeGreaterThan(20);
    resetVapidCacheForTests();
    const vapid2 = ensureVapidKeys();
    expect(vapid2.publicKey).toBe(vapid1.publicKey);
  });

  it("expands weekly RRULE across US DST boundary keeping local wall-clock 09:00 and supports overrides", async () => {
    // 2026-03-02 09:00 America/New_York (EST = UTC-5 -> 14:00Z)
    // US Spring Forward DST is Sunday 2026-03-08 -> 2026-03-09 09:00 EDT = 13:00Z!
    const startMs = wallClockToUtcMs(
      { year: 2026, month: 3, day: 2, hour: 9, minute: 0 },
      "America/New_York",
    );
    const endMs = startMs + 60 * 60 * 1000;

    const createRes = await createEvent(
      makeReq("/api/v1/calendar/events", {
        method: "POST",
        cookie: adminCookie,
        body: {
          title: "Monday Standup",
          startsAt: startMs,
          endsAt: endMs,
          timeZone: "America/New_York",
          rrule: "FREQ=WEEKLY;COUNT=3",
        },
      }),
    );
    expect(createRes.status).toBe(201);
    const { event } = await createRes.json();

    const rangeStart = Date.UTC(2026, 2, 1);
    const rangeEnd = Date.UTC(2026, 2, 25);
    const occs = listExpandedEventsForUser(userId, rangeStart, rangeEnd);
    expect(occs).toHaveLength(3);

    // Every occurrence must be 09:00 local America/New_York time
    for (const occ of occs) {
      const wall = getWallClockParts(occ.startsAt, "America/New_York");
      expect(wall.hour).toBe(9);
      expect(wall.minute).toBe(0);
    }
    // Verify UTC hour actually shifted from 14:00Z (EST) to 13:00Z (EDT) after DST!
    expect(new Date(occs[0]!.startsAt).getUTCHours()).toBe(14);
    expect(new Date(occs[1]!.startsAt).getUTCHours()).toBe(13);

    // Override the 2nd occurrence title
    const ovRes = await patchEvent(
      makeReq(`/api/v1/calendar/events/${event.id}`, {
        method: "PATCH",
        cookie: adminCookie,
        body: {
          overrideRecurrenceMs: occs[1]!.recurrenceMs,
          title: "Monday Standup (Post-DST Special)",
        },
      }),
      { params: Promise.resolve({ id: event.id }) },
    );
    expect(ovRes.status).toBe(200);

    const afterOv = listExpandedEventsForUser(userId, rangeStart, rangeEnd);
    expect(afterOv[1]!.title).toBe("Monday Standup (Post-DST Special)");
    expect(afterOv[1]!.isOverride).toBe(true);
  });

  it("imports Google Calendar .ics idempotently and serves subscribable .ics feed", async () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Google Inc//Google Calendar 70.9054//EN",
      "BEGIN:VEVENT",
      "UID:gcal-evt-100@google.com",
      "DTSTART:20260410T150000Z",
      "DTEND:20260410T160000Z",
      "SUMMARY:Product Sync",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:gcal-evt-101@google.com",
      "DTSTART;VALUE=DATE:20260412",
      "DTEND;VALUE=DATE:20260413",
      "SUMMARY:Company Holiday",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const first = importIcsForUser(userId, ics);
    expect(first.imported).toBe(2);
    expect(first.updated).toBe(0);

    // Re-import the same UID with updated title -> updates in-place, zero duplicates
    const updatedIcs = ics.replace("Product Sync", "Product Sync (Updated)");
    const second = importIcsForUser(userId, updatedIcs);
    expect(second.imported).toBe(0);
    expect(second.updated).toBe(2);

    const db = getDb();
    const allEvs = db
      .select()
      .from(calendarEvents)
      .where(eq(calendarEvents.userId, userId))
      .all();
    expect(allEvs.filter((e) => e.icalUid === "gcal-evt-100@google.com")).toHaveLength(1);
    expect(allEvs.find((e) => e.icalUid === "gcal-evt-100@google.com")?.title).toBe(
      "Product Sync (Updated)",
    );

    // Subscribable feed endpoint works with user's token
    const prefRes = getNotificationPrefs(
      makeReq("/api/v1/notifications/prefs", { cookie: adminCookie }),
    );
    const { prefs } = await prefRes.json();
    const feedRes = await getFeed(
      new Request(`${ORIGIN}/api/v1/calendar/feed/${prefs.calendarFeedToken}.ics`),
      { params: Promise.resolve({ token: `${prefs.calendarFeedToken}.ics` }) },
    );
    expect(feedRes.status).toBe(200);
    const feedText = await feedRes.text();
    expect(feedText).toContain("BEGIN:VCALENDAR");
    expect(feedText).toContain("Product Sync (Updated)");
  });

  it("prevents concurrent double-booking atomically and supports signed cancellation", async () => {
    const btRes = await createBookingType(
      makeReq("/api/v1/booking-types", {
        method: "POST",
        cookie: adminCookie,
        body: {
          slug: "coffee-chat",
          title: "Coffee Chat",
          durationMinutes: 30,
          minNoticeHours: 1,
          maxDaysAhead: 60,
        },
      }),
    );
    expect(btRes.status).toBe(201);
    const { bookingType } = await btRes.json();

    // Pick a Monday at 10:00 America/New_York (2026-05-04) with fixed "now" on 2026-05-01
    const fixedNow = Date.UTC(2026, 4, 1, 12, 0, 0);
    const slots = computeAvailableSlots({
      bookingType,
      hostTimeZone: "America/New_York",
      dateYmd: "2026-05-04",
      nowMs: fixedNow,
    });
    expect(slots.length).toBeGreaterThan(0);
    const targetSlot = slots[0]!;

    // Fire two concurrent booking attempts for the exact same slot
    const [r1, r2] = await Promise.allSettled([
      createPublicBooking({
        slug: "coffee-chat",
        guestName: "Guest One",
        guestEmail: "one@guest.test",
        startsAt: targetSlot.startsAt,
        nowMs: fixedNow,
      }),
      createPublicBooking({
        slug: "coffee-chat",
        guestName: "Guest Two",
        guestEmail: "two@guest.test",
        startsAt: targetSlot.startsAt,
        nowMs: fixedNow,
      }),
    ]);

    const fulfilled = [r1, r2].filter((r) => r.status === "fulfilled");
    const rejected = [r1, r2].filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    // Cancel via signed token and verify slot becomes available again
    const winner = (fulfilled[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof createPublicBooking>>>).value;
    const cancelled = await cancelPublicBooking(winner.cancelToken);
    expect(cancelled).toBe(true);

    const slotsAfterCancel = computeAvailableSlots({
      bookingType,
      hostTimeZone: "America/New_York",
      dateYmd: "2026-05-04",
      nowMs: fixedNow,
    });
    expect(slotsAfterCancel.some((s) => s.startsAt === targetSlot.startsAt)).toBe(true);
  });

  it("sends daily 08:00 digest and 30m event reminder exactly once (deduplicated) and skips all-day reminders", async () => {
    const db = getDb();
    db.update(users).set({ timeZone: "UTC" }).where(eq(users.id, userId)).run();

    // Create a timed event at 2026-06-15 10:00 UTC and an all-day event on 2026-06-15
    const timedStart = Date.UTC(2026, 5, 15, 10, 0, 0);
    await createEvent(
      makeReq("/api/v1/calendar/events", {
        method: "POST",
        cookie: adminCookie,
        body: {
          title: "Board Review",
          startsAt: timedStart,
          endsAt: timedStart + 3600_000,
          timeZone: "UTC",
        },
      }),
    );

    const allDayStart = Date.UTC(2026, 5, 16, 0, 0, 0);
    await createEvent(
      makeReq("/api/v1/calendar/events", {
        method: "POST",
        cookie: adminCookie,
        body: {
          title: "All-Day Offsite",
          startsAt: allDayStart,
          endsAt: allDayStart + 86400_000,
          allDay: true,
          timeZone: "UTC",
        },
      }),
    );

    // 1. Run scheduler twice at 08:00 UTC -> digest fires once, deduplicated on second run
    const morningMs = Date.UTC(2026, 5, 15, 8, 0, 30);
    const tick1 = await runNotificationSchedulerTick(morningMs);
    expect(tick1.digestsSent).toBe(1);
    const tick2 = await runNotificationSchedulerTick(morningMs + 30_000);
    expect(tick2.digestsSent).toBe(0);

    // 2. Run scheduler twice at 09:30 UTC (30m before Board Review) -> reminder fires once
    const remMs = Date.UTC(2026, 5, 15, 9, 30, 15);
    const tick3 = await runNotificationSchedulerTick(remMs);
    expect(tick3.remindersSent).toBe(1);
    const tick4 = await runNotificationSchedulerTick(remMs + 30_000);
    expect(tick4.remindersSent).toBe(0);

    // 3. Run scheduler at 23:30 UTC (30m before All-Day Offsite midnight) -> skipped!
    const allDayCheckMs = Date.UTC(2026, 5, 15, 23, 30, 15);
    const tick5 = await runNotificationSchedulerTick(allDayCheckMs);
    expect(tick5.remindersSent).toBe(0);

    const stored = db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .all();
    expect(stored.some((n) => n.type === "daily_digest" && n.body.includes("Board Review"))).toBe(
      true,
    );
    expect(
      stored.some((n) => n.type === "event_reminder" && n.title.includes("Board Review")),
    ).toBe(true);
  });
});
