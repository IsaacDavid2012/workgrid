import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { calendarEvents } from "@/db/schema";
import { getConfig } from "@/lib/config";
import { apiError, apiOk } from "@/lib/http";
import { newId } from "@/lib/id";
import { authenticateRequest } from "@/modules/auth/guard";
import { listExpandedEventsForUser } from "@/modules/calendar/recurrence";
import { safeTimeZone } from "@/modules/calendar/tz";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "calendar:read" });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const now = Date.now();
  const startRaw = url.searchParams.get("start");
  const endRaw = url.searchParams.get("end");
  const expand = url.searchParams.get("expand") !== "false";

  const startMs = startRaw
    ? Number.isFinite(Number(startRaw))
      ? Number(startRaw)
      : Date.parse(startRaw)
    : now - 7 * 24 * 60 * 60 * 1000;
  const endMs = endRaw
    ? Number.isFinite(Number(endRaw))
      ? Number(endRaw)
      : Date.parse(endRaw)
    : now + 35 * 24 * 60 * 60 * 1000;

  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return apiError(400, "VALIDATION_ERROR", "Invalid start/end range");
  }

  if (expand) {
    const items = listExpandedEventsForUser(auth.ctx.user.id, startMs, endMs);
    return apiOk({ items });
  }

  const db = getDb();
  const raw = db
    .select()
    .from(calendarEvents)
    .where(eq(calendarEvents.userId, auth.ctx.user.id))
    .all();

  return apiOk({ items: raw });
}

const CreateEventSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(10_000).optional().default(""),
  location: z.string().max(500).optional().default(""),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().default("#2563eb"),
  startsAt: z.number().int(),
  endsAt: z.number().int(),
  allDay: z.boolean().optional().default(false),
  timeZone: z.string().max(64).optional(),
  rrule: z.string().max(500).nullable().optional(),
  attendees: z
    .array(
      z.object({
        email: z.string().email(),
        name: z.string().optional(),
        status: z.string().optional(),
      }),
    )
    .optional()
    .default([]),
  reminderOffsets: z.array(z.number().int().min(0).max(10080)).optional().default([120, 30, 5]),
});

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "calendar:write" });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = CreateEventSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid event");
  }

  if (parsed.data.endsAt < parsed.data.startsAt) {
    return apiError(400, "VALIDATION_ERROR", "endsAt must be >= startsAt");
  }

  const now = Date.now();
  const id = newId("evt");
  const tz = safeTimeZone(parsed.data.timeZone || auth.ctx.user.timeZone);
  const icalUid = `${id}@${getConfig().rpId || "workgrid.local"}`;

  const row = {
    id,
    userId: auth.ctx.user.id,
    icalUid,
    title: parsed.data.title.trim(),
    description: parsed.data.description,
    location: parsed.data.location,
    color: parsed.data.color,
    startsAt: parsed.data.startsAt,
    endsAt: parsed.data.endsAt,
    allDay: parsed.data.allDay,
    timeZone: tz,
    rrule: parsed.data.rrule?.trim() || null,
    exdatesJson: "[]",
    attendeesJson: JSON.stringify(parsed.data.attendees),
    reminderOffsetsJson: JSON.stringify(parsed.data.reminderOffsets),
    sequence: 0,
    source: "local" as const,
    createdAt: now,
    updatedAt: now,
  };

  const db = getDb();
  db.insert(calendarEvents).values(row).run();

  return apiOk({ event: row }, 201);
}
