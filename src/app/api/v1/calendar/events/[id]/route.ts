import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { calendarEventOverrides, calendarEvents } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { newId } from "@/lib/id";
import { authenticateRequest } from "@/modules/auth/guard";
import { deleteCalendarEvent } from "@/modules/calendar/recurrence";

export const dynamic = "force-dynamic";

const PatchEventSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(10_000).optional(),
  location: z.string().max(500).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  startsAt: z.number().int().optional(),
  endsAt: z.number().int().optional(),
  allDay: z.boolean().optional(),
  rrule: z.string().max(500).nullable().optional(),
  reminderOffsets: z.array(z.number().int().min(0).max(10080)).optional(),
  // Optional single-occurrence override
  overrideRecurrenceMs: z.number().int().optional(),
  overrideCancelled: z.boolean().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "calendar:write" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const existing = db
    .select()
    .from(calendarEvents)
    .where(and(eq(calendarEvents.id, id), eq(calendarEvents.userId, auth.ctx.user.id)))
    .get();
  if (!existing) return apiError(404, "NOT_FOUND", "Event not found");

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = PatchEventSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", "Invalid event update");
  }

  // Single occurrence override for recurring event
  if (parsed.data.overrideRecurrenceMs !== undefined) {
    const recMs = parsed.data.overrideRecurrenceMs;
    const existingOv = db
      .select()
      .from(calendarEventOverrides)
      .where(
        and(
          eq(calendarEventOverrides.eventId, existing.id),
          eq(calendarEventOverrides.recurrenceMs, recMs),
        ),
      )
      .get();

    if (existingOv) {
      db.update(calendarEventOverrides)
        .set({
          title: parsed.data.title ?? existingOv.title,
          location: parsed.data.location ?? existingOv.location,
          startsAt: parsed.data.startsAt ?? existingOv.startsAt,
          endsAt: parsed.data.endsAt ?? existingOv.endsAt,
          cancelled: parsed.data.overrideCancelled ?? existingOv.cancelled,
        })
        .where(eq(calendarEventOverrides.id, existingOv.id))
        .run();
    } else {
      db.insert(calendarEventOverrides)
        .values({
          id: newId("ovr"),
          eventId: existing.id,
          recurrenceMs: recMs,
          title: parsed.data.title ?? null,
          location: parsed.data.location ?? null,
          startsAt: parsed.data.startsAt ?? null,
          endsAt: parsed.data.endsAt ?? null,
          cancelled: parsed.data.overrideCancelled ?? false,
        })
        .run();
    }

    return apiOk({ ok: true, override: true });
  }

  const updates: Partial<typeof calendarEvents.$inferInsert> = {
    updatedAt: Date.now(),
    sequence: existing.sequence + 1,
  };
  if (parsed.data.title !== undefined) updates.title = parsed.data.title.trim();
  if (parsed.data.description !== undefined) updates.description = parsed.data.description;
  if (parsed.data.location !== undefined) updates.location = parsed.data.location;
  if (parsed.data.color !== undefined) updates.color = parsed.data.color;
  if (parsed.data.startsAt !== undefined) updates.startsAt = parsed.data.startsAt;
  if (parsed.data.endsAt !== undefined) updates.endsAt = parsed.data.endsAt;
  if (parsed.data.allDay !== undefined) updates.allDay = parsed.data.allDay;
  if (parsed.data.rrule !== undefined) updates.rrule = parsed.data.rrule;
  if (parsed.data.reminderOffsets !== undefined) {
    updates.reminderOffsetsJson = JSON.stringify(parsed.data.reminderOffsets);
  }

  db.update(calendarEvents).set(updates).where(eq(calendarEvents.id, existing.id)).run();
  return apiOk({ ok: true });
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "calendar:write" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const deleted = deleteCalendarEvent(auth.ctx.user.id, id);
  if (!deleted) return apiError(404, "NOT_FOUND", "Event not found");
  return apiOk({ deleted: true });
}
