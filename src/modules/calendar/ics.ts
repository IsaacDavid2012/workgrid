import { and, eq } from "drizzle-orm";
import { getDb } from "../../db/index";
import {
  calendarEventOverrides,
  calendarEvents,
  type CalendarEventRow,
} from "../../db/schema";
import { newId } from "../../lib/id";
import { safeTimeZone, wallClockToUtcMs } from "./tz";

export interface ParsedIcsEvent {
  uid: string;
  summary: string;
  description: string;
  location: string;
  startsAt: number;
  endsAt: number;
  allDay: boolean;
  timeZone: string;
  rrule: string | null;
  exdates: number[];
  recurrenceIdMs: number | null;
  cancelled: boolean;
  attendees: Array<{ email: string; name?: string; status?: string }>;
  sequence: number;
}

function unfoldIcsLines(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const unfolded = normalized.replace(/\n[ \t]/g, "");
  return unfolded.split("\n");
}

function unescapeIcsText(val: string): string {
  return val
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

function escapeIcsText(val: string): string {
  return val
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function parseIcsDate(
  value: string,
  params: Record<string, string>,
): { ms: number; allDay: boolean; timeZone: string } {
  const v = value.trim();
  const tzid = params.TZID ? safeTimeZone(params.TZID) : "UTC";

  // Date-only: YYYYMMDD
  if (/^\d{8}$/.test(v) || params.VALUE === "DATE") {
    const y = Number(v.slice(0, 4));
    const m = Number(v.slice(4, 6));
    const d = Number(v.slice(6, 8));
    return { ms: Date.UTC(y, m - 1, d, 0, 0, 0), allDay: true, timeZone: tzid };
  }

  // Date-time: YYYYMMDDTHHMMSS(Z)?
  const match = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i);
  if (!match) {
    const fallback = Date.parse(v);
    return { ms: Number.isFinite(fallback) ? fallback : Date.now(), allDay: false, timeZone: tzid };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const isUtc = Boolean(match[7]);

  if (isUtc) {
    return {
      ms: Date.UTC(year, month - 1, day, hour, minute, second),
      allDay: false,
      timeZone: "UTC",
    };
  }

  return {
    ms: wallClockToUtcMs({ year, month, day, hour, minute, second }, tzid),
    allDay: false,
    timeZone: tzid,
  };
}

export function parseIcsCalendar(icsText: string): {
  method: string;
  events: ParsedIcsEvent[];
} {
  const lines = unfoldIcsLines(icsText);
  let method = "PUBLISH";
  const events: ParsedIcsEvent[] = [];

  let inEvent = false;
  let props: Array<{ name: string; params: Record<string, string>; value: string }> = [];

  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      inEvent = true;
      props = [];
      continue;
    }
    if (line === "END:VEVENT" && inEvent) {
      inEvent = false;
      const ev = buildParsedEvent(props);
      if (ev) events.push(ev);
      continue;
    }

    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const left = line.slice(0, colonIdx);
    const value = line.slice(colonIdx + 1);
    const [rawName, ...paramParts] = left.split(";");
    const name = (rawName || "").toUpperCase().trim();

    if (!inEvent) {
      if (name === "METHOD") method = value.trim().toUpperCase();
      continue;
    }

    const params: Record<string, string> = {};
    for (const part of paramParts) {
      const eqIdx = part.indexOf("=");
      if (eqIdx !== -1) {
        const pk = part.slice(0, eqIdx).toUpperCase().trim();
        const pv = part.slice(eqIdx + 1).replace(/^"|"$/g, "").trim();
        params[pk] = pv;
      }
    }
    props.push({ name, params, value });
  }

  return { method, events };
}

function buildParsedEvent(
  props: Array<{ name: string; params: Record<string, string>; value: string }>,
): ParsedIcsEvent | null {
  let uid = "";
  let summary = "(Untitled Event)";
  let description = "";
  let location = "";
  let startParsed: { ms: number; allDay: boolean; timeZone: string } | null = null;
  let endParsed: { ms: number; allDay: boolean; timeZone: string } | null = null;
  let rrule: string | null = null;
  const exdates: number[] = [];
  let recurrenceIdMs: number | null = null;
  let cancelled = false;
  let sequence = 0;
  const attendees: Array<{ email: string; name?: string; status?: string }> = [];

  for (const p of props) {
    switch (p.name) {
      case "UID":
        uid = p.value.trim();
        break;
      case "SUMMARY":
        summary = unescapeIcsText(p.value.trim()) || "(Untitled Event)";
        break;
      case "DESCRIPTION":
        description = unescapeIcsText(p.value.trim());
        break;
      case "LOCATION":
        location = unescapeIcsText(p.value.trim());
        break;
      case "DTSTART":
        startParsed = parseIcsDate(p.value, p.params);
        break;
      case "DTEND":
        endParsed = parseIcsDate(p.value, p.params);
        break;
      case "RRULE":
        rrule = p.value.trim();
        break;
      case "EXDATE":
        for (const item of p.value.split(",")) {
          const parsed = parseIcsDate(item, p.params);
          exdates.push(parsed.ms);
        }
        break;
      case "RECURRENCE-ID":
        recurrenceIdMs = parseIcsDate(p.value, p.params).ms;
        break;
      case "STATUS":
        if (p.value.trim().toUpperCase() === "CANCELLED") cancelled = true;
        break;
      case "SEQUENCE":
        sequence = Number(p.value.trim()) || 0;
        break;
      case "ATTENDEE": {
        const email = p.value.replace(/^mailto:/i, "").trim().toLowerCase();
        if (email) {
          attendees.push({
            email,
            name: p.params.CN,
            status: p.params.PARTSTAT?.toLowerCase() || "needs-action",
          });
        }
        break;
      }
    }
  }

  if (!startParsed) return null;
  if (!uid) uid = `${newId("evt")}@workgrid.local`;

  const endsAt = endParsed
    ? endParsed.ms
    : startParsed.allDay
      ? startParsed.ms + 24 * 60 * 60 * 1000
      : startParsed.ms + 60 * 60 * 1000;

  return {
    uid,
    summary,
    description,
    location,
    startsAt: startParsed.ms,
    endsAt,
    allDay: startParsed.allDay,
    timeZone: startParsed.timeZone,
    rrule,
    exdates,
    recurrenceIdMs,
    cancelled,
    attendees,
    sequence,
  };
}

/**
 * Idempotent Google Calendar / RFC 5545 .ics importer keyed by (user_id, ical_uid)
 * and (event_id, recurrence_ms) for RECURRENCE-ID overrides.
 */
export function importIcsForUser(
  userId: string,
  icsText: string,
  source: "import" | "invite" = "import",
): { imported: number; updated: number; overrides: number } {
  const { events } = parseIcsCalendar(icsText);
  const db = getDb();
  const now = Date.now();

  let imported = 0;
  let updated = 0;
  let overrides = 0;

  // Process master events first, then RECURRENCE-ID overrides
  const masters = events.filter((e) => e.recurrenceIdMs === null);
  const recs = events.filter((e) => e.recurrenceIdMs !== null);

  for (const ev of masters) {
    const existing = db
      .select()
      .from(calendarEvents)
      .where(and(eq(calendarEvents.userId, userId), eq(calendarEvents.icalUid, ev.uid)))
      .get();

    if (existing) {
      db.update(calendarEvents)
        .set({
          title: ev.summary,
          description: ev.description,
          location: ev.location,
          startsAt: ev.startsAt,
          endsAt: ev.endsAt,
          allDay: ev.allDay,
          timeZone: ev.timeZone,
          rrule: ev.rrule,
          exdatesJson: JSON.stringify(ev.exdates),
          attendeesJson: JSON.stringify(ev.attendees),
          sequence: ev.sequence,
          updatedAt: now,
        })
        .where(eq(calendarEvents.id, existing.id))
        .run();
      updated += 1;
    } else {
      db.insert(calendarEvents)
        .values({
          id: newId("evt"),
          userId,
          icalUid: ev.uid,
          title: ev.summary,
          description: ev.description,
          location: ev.location,
          color: "#2563eb",
          startsAt: ev.startsAt,
          endsAt: ev.endsAt,
          allDay: ev.allDay,
          timeZone: ev.timeZone,
          rrule: ev.rrule,
          exdatesJson: JSON.stringify(ev.exdates),
          attendeesJson: JSON.stringify(ev.attendees),
          reminderOffsetsJson: "[120,30,5]",
          sequence: ev.sequence,
          source,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      imported += 1;
    }
  }

  for (const ov of recs) {
    const master = db
      .select()
      .from(calendarEvents)
      .where(and(eq(calendarEvents.userId, userId), eq(calendarEvents.icalUid, ov.uid)))
      .get();
    if (!master) continue;

    const existingOv = db
      .select()
      .from(calendarEventOverrides)
      .where(
        and(
          eq(calendarEventOverrides.eventId, master.id),
          eq(calendarEventOverrides.recurrenceMs, ov.recurrenceIdMs!),
        ),
      )
      .get();

    if (existingOv) {
      db.update(calendarEventOverrides)
        .set({
          startsAt: ov.startsAt,
          endsAt: ov.endsAt,
          title: ov.summary,
          location: ov.location,
          cancelled: ov.cancelled,
        })
        .where(eq(calendarEventOverrides.id, existingOv.id))
        .run();
    } else {
      db.insert(calendarEventOverrides)
        .values({
          id: newId("ovr"),
          eventId: master.id,
          recurrenceMs: ov.recurrenceIdMs!,
          startsAt: ov.startsAt,
          endsAt: ov.endsAt,
          title: ov.summary,
          location: ov.location,
          cancelled: ov.cancelled,
        })
        .run();
    }
    overrides += 1;
  }

  return { imported, updated, overrides };
}

function formatIcsUtc(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(
    d.getUTCHours(),
  )}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

function formatIcsDateOnly(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}

export function serializeEventsToIcs(
  events: CalendarEventRow[],
  options: { method?: "PUBLISH" | "REQUEST" | "CANCEL"; prodId?: string; organizerEmail?: string } = {},
): string {
  const method = options.method ?? "PUBLISH";
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${options.prodId || "-//WorkGrid//Calendar//EN"}`,
    "CALSCALE:GREGORIAN",
    `METHOD:${method}`,
  ];

  const dtstamp = formatIcsUtc(Date.now());
  for (const ev of events) {
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${ev.icalUid}`);
    lines.push(`DTSTAMP:${dtstamp}`);
    lines.push(`SEQUENCE:${ev.sequence}`);
    if (ev.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${formatIcsDateOnly(ev.startsAt)}`);
      lines.push(`DTEND;VALUE=DATE:${formatIcsDateOnly(ev.endsAt)}`);
    } else {
      lines.push(`DTSTART:${formatIcsUtc(ev.startsAt)}`);
      lines.push(`DTEND:${formatIcsUtc(ev.endsAt)}`);
    }
    lines.push(`SUMMARY:${escapeIcsText(ev.title)}`);
    if (ev.description) lines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`);
    if (ev.location) lines.push(`LOCATION:${escapeIcsText(ev.location)}`);
    if (ev.rrule) lines.push(`RRULE:${ev.rrule.replace(/^RRULE:/i, "")}`);
    if (options.organizerEmail) lines.push(`ORGANIZER:mailto:${options.organizerEmail}`);

    const attendees = JSON.parse(ev.attendeesJson) as Array<{
      email: string;
      name?: string;
      status?: string;
    }>;
    for (const att of attendees) {
      const cn = att.name ? `;CN=${escapeIcsText(att.name)}` : "";
      lines.push(`ATTENDEE${cn};RSVP=TRUE:mailto:${att.email}`);
    }
    if (method === "CANCEL") {
      lines.push("STATUS:CANCELLED");
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR", "");
  return lines.join("\r\n");
}
