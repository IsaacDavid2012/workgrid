import { and, eq, gte, lt } from "drizzle-orm";
import { getDb, getSqlite } from "../../db/index";
import {
  bookings,
  bookingTypes,
  calendarEvents,
  users,
  type BookingRow,
  type BookingTypeRow,
} from "../../db/schema";
import { getConfig } from "../../lib/config";
import { randomToken, sha256Hex } from "../../lib/crypto";
import { newId } from "../../lib/id";
import { serializeEventsToIcs } from "../calendar/ics";
import { listExpandedEventsForUser } from "../calendar/recurrence";
import { formatDateYmd, formatTimeHm, safeTimeZone, wallClockToUtcMs } from "../calendar/tz";
import { queueOutboundEmail } from "../mail/outbound";
import { notifyUser } from "../notifications/service";

export interface DayWindow {
  start: string; // "09:00"
  end: string; // "17:00"
}

// Keys are "0" (Sun) .. "6" (Sat)
export type WeeklyAvailability = Record<string, DayWindow[]>;

export const DEFAULT_AVAILABILITY: WeeklyAvailability = {
  "1": [{ start: "09:00", end: "17:00" }],
  "2": [{ start: "09:00", end: "17:00" }],
  "3": [{ start: "09:00", end: "17:00" }],
  "4": [{ start: "09:00", end: "17:00" }],
  "5": [{ start: "09:00", end: "17:00" }],
};

export interface AvailableSlot {
  startsAt: number;
  endsAt: number;
}

export function computeAvailableSlots(params: {
  bookingType: BookingTypeRow;
  hostTimeZone: string;
  dateYmd: string; // "YYYY-MM-DD" in hostTimeZone
  nowMs?: number;
}): AvailableSlot[] {
  const { bookingType, hostTimeZone, dateYmd } = params;
  const nowMs = params.nowMs ?? Date.now();
  const tz = safeTimeZone(hostTimeZone);

  const [y, m, d] = dateYmd.split("-").map(Number);
  if (!y || !m || !d) return [];

  const dayStartMs = wallClockToUtcMs({ year: y, month: m, day: d, hour: 0, minute: 0 }, tz);
  const dayEndMs = dayStartMs + 24 * 60 * 60 * 1000;

  // Enforce maxDaysAhead
  const maxAheadMs = nowMs + bookingType.maxDaysAhead * 24 * 60 * 60 * 1000;
  if (dayStartMs > maxAheadMs) return [];

  // Enforce dailyLimit if > 0
  if (bookingType.dailyLimit > 0) {
    const db = getDb();
    const existingCount = db
      .select({ id: bookings.id })
      .from(bookings)
      .where(
        and(
          eq(bookings.bookingTypeId, bookingType.id),
          eq(bookings.status, "confirmed"),
          gte(bookings.startsAt, dayStartMs),
          lt(bookings.startsAt, dayEndMs),
        ),
      )
      .all().length;
    if (existingCount >= bookingType.dailyLimit) return [];
  }

  // Determine weekday of dateYmd
  const weekday = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
  const availability = JSON.parse(bookingType.availabilityJson) as WeeklyAvailability;
  const windows = availability[String(weekday)] ?? [];
  if (windows.length === 0) return [];

  const durationMs = bookingType.durationMinutes * 60 * 1000;
  const bufBeforeMs = bookingType.bufferBeforeMin * 60 * 1000;
  const bufAfterMs = bookingType.bufferAfterMin * 60 * 1000;
  const minStartMs = nowMs + bookingType.minNoticeHours * 60 * 60 * 1000;
  const stepMs = 15 * 60 * 1000; // 15-minute increments

  // Fetch host's existing calendar events across padded day
  const busy = listExpandedEventsForUser(
    bookingType.userId,
    dayStartMs - bufBeforeMs - 3600_000,
    dayEndMs + bufAfterMs + 3600_000,
  ).filter((e) => !e.allDay);

  const slots: AvailableSlot[] = [];

  for (const win of windows) {
    const [sh, sm] = win.start.split(":").map(Number);
    const [eh, em] = win.end.split(":").map(Number);
    if (sh === undefined || sm === undefined || eh === undefined || em === undefined) continue;

    const winStart = wallClockToUtcMs({ year: y, month: m, day: d, hour: sh, minute: sm }, tz);
    const winEnd = wallClockToUtcMs({ year: y, month: m, day: d, hour: eh, minute: em }, tz);

    for (let cursor = winStart; cursor + durationMs <= winEnd; cursor += stepMs) {
      const slotEnd = cursor + durationMs;
      if (cursor < minStartMs) continue;
      if (cursor > maxAheadMs) continue;

      const blockedStart = cursor - bufBeforeMs;
      const blockedEnd = slotEnd + bufAfterMs;
      const overlaps = busy.some((ev) => ev.startsAt < blockedEnd && ev.endsAt > blockedStart);
      if (!overlaps) {
        slots.push({ startsAt: cursor, endsAt: slotEnd });
      }
    }
  }

  return slots;
}

export interface CreatePublicBookingInput {
  slug: string;
  guestName: string;
  guestEmail: string;
  guestNotes?: string;
  startsAt: number;
  nowMs?: number;
}

/**
 * Atomically books a slot inside a SQLite IMMEDIATE transaction to prevent
 * concurrent double-booking races, creates the host's calendar event,
 * emails a confirmation .ics if a mailbox is linked, and sends an instant host notification.
 */
export async function createPublicBooking(input: CreatePublicBookingInput): Promise<{
  booking: BookingRow;
  cancelToken: string;
  cancelUrl: string;
  ics: string;
}> {
  const sqlite = getSqlite();
  const db = getDb();
  const nowMs = input.nowMs ?? Date.now();

  const txResult = sqlite
    .transaction(() => {
      const bt = db
        .select()
        .from(bookingTypes)
        .where(and(eq(bookingTypes.slug, input.slug), eq(bookingTypes.active, true)))
        .get();

      if (!bt) {
        throw Object.assign(new Error("Booking page not found or inactive"), { status: 404 });
      }

      const host = db.select().from(users).where(eq(users.id, bt.userId)).get();
      if (!host || host.disabled) {
        throw Object.assign(new Error("Host unavailable"), { status: 404 });
      }

      const hostTz = safeTimeZone(host.timeZone);
      const dateYmd = formatDateYmd(input.startsAt, hostTz);
      const validSlots = computeAvailableSlots({
        bookingType: bt,
        hostTimeZone: hostTz,
        dateYmd,
        nowMs,
      });

      const matched = validSlots.find((s) => s.startsAt === input.startsAt);
      if (!matched) {
        throw Object.assign(new Error("Selected time slot is no longer available"), {
          status: 409,
        });
      }

      const eventId = newId("evt");
      const bookingId = newId("bkg");
      const cancelToken = randomToken(24);
      const cancelTokenHash = sha256Hex(cancelToken);
      const icalUid = `${eventId}@${getConfig().rpId || "workgrid.local"}`;

      const eventRow = {
        id: eventId,
        userId: host.id,
        icalUid,
        title: `${bt.title} with ${input.guestName.trim()}`,
        description: [
          `Booked by ${input.guestName.trim()} (${input.guestEmail.trim()})`,
          input.guestNotes?.trim() ? `\nNotes: ${input.guestNotes.trim()}` : "",
        ].join(""),
        location: bt.location,
        color: "#0f766e",
        startsAt: matched.startsAt,
        endsAt: matched.endsAt,
        allDay: false,
        timeZone: hostTz,
        rrule: null,
        exdatesJson: "[]",
        attendeesJson: JSON.stringify([
          { email: input.guestEmail.trim().toLowerCase(), name: input.guestName.trim(), status: "accepted" },
        ]),
        reminderOffsetsJson: "[120,30,5]",
        sequence: 0,
        source: "booking" as const,
        createdAt: nowMs,
        updatedAt: nowMs,
      };

      db.insert(calendarEvents).values(eventRow).run();

      const bookingRow: BookingRow = {
        id: bookingId,
        bookingTypeId: bt.id,
        calendarEventId: eventId,
        guestName: input.guestName.trim(),
        guestEmail: input.guestEmail.trim().toLowerCase(),
        guestNotes: (input.guestNotes || "").trim(),
        startsAt: matched.startsAt,
        endsAt: matched.endsAt,
        status: "confirmed",
        cancelTokenHash,
        createdAt: nowMs,
      };

      db.insert(bookings).values(bookingRow).run();

      return { bt, host, hostTz, eventRow, bookingRow, cancelToken };
    })
    .immediate();

  const cancelUrl = `${getConfig().appUrl}/book/${txResult.bt.slug}/cancel?token=${txResult.cancelToken}`;
  const ics = serializeEventsToIcs([txResult.eventRow], {
    method: "REQUEST",
    organizerEmail: txResult.host.email,
  });

  // Notify host immediately (in-app + WebSocket + Web Push)
  await notifyUser({
    userId: txResult.host.id,
    type: "booking_confirmed",
    title: `New Booking: ${txResult.bt.title}`,
    body: `${txResult.bookingRow.guestName} · ${formatDateYmd(
      txResult.bookingRow.startsAt,
      txResult.hostTz,
    )} ${formatTimeHm(txResult.bookingRow.startsAt, txResult.hostTz)}`,
    linkUrl: `/calendar?date=${formatDateYmd(txResult.bookingRow.startsAt, txResult.hostTz)}`,
  });

  // Queue confirmation .ics email if a mailbox is linked
  if (txResult.bt.mailboxId) {
    try {
      await queueOutboundEmail({
        mailboxId: txResult.bt.mailboxId,
        from: txResult.host.email,
        to: [txResult.bookingRow.guestEmail],
        subject: `Confirmed: ${txResult.bt.title}`,
        text: `Hi ${txResult.bookingRow.guestName},\n\nYour booking "${txResult.bt.title}" is confirmed.\n\nCancel or reschedule: ${cancelUrl}\n`,
        undoDelaySec: 0,
        attachments: [
          {
            filename: "invite.ics",
            contentType: "text/calendar; charset=utf-8; method=REQUEST",
            contentBase64: Buffer.from(ics, "utf8").toString("base64"),
          },
        ],
      });
    } catch {
      // Non-fatal if outbound mail transport isn't configured yet
    }
  }

  return {
    booking: txResult.bookingRow,
    cancelToken: txResult.cancelToken,
    cancelUrl,
    ics,
  };
}

export async function cancelPublicBooking(cancelToken: string): Promise<boolean> {
  const db = getDb();
  const hash = sha256Hex(cancelToken.trim());
  const row = db
    .select()
    .from(bookings)
    .where(and(eq(bookings.cancelTokenHash, hash), eq(bookings.status, "confirmed")))
    .get();
  if (!row) return false;

  db.update(bookings).set({ status: "cancelled" }).where(eq(bookings.id, row.id)).run();
  if (row.calendarEventId) {
    db.delete(calendarEvents).where(eq(calendarEvents.id, row.calendarEventId)).run();
  }
  return true;
}
