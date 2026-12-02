import { RRule } from "rrule";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "../../db/index";
import {
  calendarEventOverrides,
  calendarEvents,
  type CalendarEventOverrideRow,
  type CalendarEventRow,
} from "../../db/schema";
import { getWallClockParts, safeTimeZone, wallClockToUtcMs } from "./tz";

export interface ExpandedOccurrence {
  eventId: string;
  occurrenceId: string;
  recurrenceMs: number | null;
  icalUid: string;
  title: string;
  description: string;
  location: string;
  color: string;
  startsAt: number;
  endsAt: number;
  allDay: boolean;
  timeZone: string;
  rrule: string | null;
  attendees: Array<{ email: string; name?: string; status?: string }>;
  reminderOffsets: number[];
  source: CalendarEventRow["source"];
  isOverride: boolean;
}

export function expandEventOccurrences(
  event: CalendarEventRow,
  overrides: CalendarEventOverrideRow[],
  rangeStartMs: number,
  rangeEndMs: number,
): ExpandedOccurrence[] {
  const durationMs = Math.max(0, event.endsAt - event.startsAt);
  const attendees = JSON.parse(event.attendeesJson) as ExpandedOccurrence["attendees"];
  const reminderOffsets = JSON.parse(event.reminderOffsetsJson) as number[];

  // Non-recurring event
  if (!event.rrule) {
    if (event.endsAt <= rangeStartMs || event.startsAt >= rangeEndMs) {
      return [];
    }
    return [
      {
        eventId: event.id,
        occurrenceId: event.id,
        recurrenceMs: null,
        icalUid: event.icalUid,
        title: event.title,
        description: event.description,
        location: event.location,
        color: event.color,
        startsAt: event.startsAt,
        endsAt: event.endsAt,
        allDay: event.allDay,
        timeZone: event.timeZone,
        rrule: null,
        attendees,
        reminderOffsets,
        source: event.source,
        isOverride: false,
      },
    ];
  }

  // Recurring event: expand in local wall-clock time so DST transitions keep local wall-clock time!
  const tz = safeTimeZone(event.timeZone);
  const startWall = getWallClockParts(event.startsAt, tz);
  const dtstartFloating = new Date(
    Date.UTC(
      startWall.year,
      startWall.month - 1,
      startWall.day,
      startWall.hour,
      startWall.minute,
      startWall.second,
    ),
  );

  let rule: RRule;
  try {
    const cleanRrule = event.rrule.replace(/^RRULE:/i, "").trim();
    const parsedOpts = RRule.parseString(cleanRrule);
    rule = new RRule({
      ...parsedOpts,
      dtstart: dtstartFloating,
    });
  } catch {
    return [];
  }

  const exdates = new Set<number>(JSON.parse(event.exdatesJson) as number[]);
  const overrideByRecurrence = new Map<number, CalendarEventOverrideRow>();
  for (const ov of overrides) {
    overrideByRecurrence.set(ov.recurrenceMs, ov);
  }

  // Pad window by +/- 26 hours to cover all timezone offsets & durations
  const padMs = 26 * 60 * 60 * 1000 + durationMs;
  const floatingStart = new Date(rangeStartMs - padMs);
  const floatingEnd = new Date(rangeEndMs + padMs);

  const rawDates = rule.between(floatingStart, floatingEnd, true);
  const results: ExpandedOccurrence[] = [];

  for (const d of rawDates) {
    const occStartUtc = event.allDay
      ? d.getTime()
      : wallClockToUtcMs(
          {
            year: d.getUTCFullYear(),
            month: d.getUTCMonth() + 1,
            day: d.getUTCDate(),
            hour: d.getUTCHours(),
            minute: d.getUTCMinutes(),
            second: d.getUTCSeconds(),
          },
          tz,
        );

    if (exdates.has(occStartUtc)) continue;

    const ov = overrideByRecurrence.get(occStartUtc);
    if (ov?.cancelled) continue;

    const finalStart = ov?.startsAt ?? occStartUtc;
    const finalEnd = ov?.endsAt ?? finalStart + durationMs;

    if (finalEnd <= rangeStartMs || finalStart >= rangeEndMs) continue;

    results.push({
      eventId: event.id,
      occurrenceId: `${event.id}:${occStartUtc}`,
      recurrenceMs: occStartUtc,
      icalUid: event.icalUid,
      title: ov?.title ?? event.title,
      description: event.description,
      location: ov?.location ?? event.location,
      color: event.color,
      startsAt: finalStart,
      endsAt: finalEnd,
      allDay: event.allDay,
      timeZone: event.timeZone,
      rrule: event.rrule,
      attendees,
      reminderOffsets,
      source: event.source,
      isOverride: Boolean(ov),
    });
  }

  return results;
}

export function listExpandedEventsForUser(
  userId: string,
  rangeStartMs: number,
  rangeEndMs: number,
): ExpandedOccurrence[] {
  const db = getDb();
  const events = db
    .select()
    .from(calendarEvents)
    .where(eq(calendarEvents.userId, userId))
    .all();

  if (events.length === 0) return [];

  const recurringIds = events.filter((e) => e.rrule).map((e) => e.id);
  const overridesByEvent = new Map<string, CalendarEventOverrideRow[]>();

  if (recurringIds.length > 0) {
    const ovRows = db
      .select()
      .from(calendarEventOverrides)
      .where(inArray(calendarEventOverrides.eventId, recurringIds))
      .all();
    for (const ov of ovRows) {
      const list = overridesByEvent.get(ov.eventId) ?? [];
      list.push(ov);
      overridesByEvent.set(ov.eventId, list);
    }
  }

  const expanded: ExpandedOccurrence[] = [];
  for (const ev of events) {
    const ovs = overridesByEvent.get(ev.id) ?? [];
    expanded.push(...expandEventOccurrences(ev, ovs, rangeStartMs, rangeEndMs));
  }

  expanded.sort((a, b) => a.startsAt - b.startsAt || a.title.localeCompare(b.title));
  return expanded;
}

export function hasConflictInRange(
  userId: string,
  startMs: number,
  endMs: number,
): boolean {
  const occs = listExpandedEventsForUser(userId, startMs, endMs);
  return occs.some((o) => !o.allDay && o.startsAt < endMs && o.endsAt > startMs);
}

export function deleteCalendarEvent(userId: string, eventId: string): boolean {
  const db = getDb();
  const res = db
    .delete(calendarEvents)
    .where(and(eq(calendarEvents.id, eventId), eq(calendarEvents.userId, userId)))
    .run();
  return res.changes > 0;
}
