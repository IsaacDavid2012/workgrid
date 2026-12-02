import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { bookingTypes } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { newId } from "@/lib/id";
import { authenticateRequest } from "@/modules/auth/guard";
import { DEFAULT_AVAILABILITY } from "@/modules/booking/service";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "calendar:read" });
  if (!auth.ok) return auth.response;

  const db = getDb();
  const rows = db
    .select()
    .from(bookingTypes)
    .where(eq(bookingTypes.userId, auth.ctx.user.id))
    .orderBy(desc(bookingTypes.createdAt))
    .all();

  return apiOk({
    items: rows.map((r) => ({
      ...r,
      availability: JSON.parse(r.availabilityJson),
    })),
  });
}

const CreateBookingTypeSchema = z.object({
  slug: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9-]+$/i, "Slug may only contain letters, digits, and hyphens"),
  title: z.string().min(1).max(120),
  description: z.string().max(2000).optional().default(""),
  durationMinutes: z.number().int().min(15).max(240).optional().default(30),
  bufferBeforeMin: z.number().int().min(0).max(120).optional().default(0),
  bufferAfterMin: z.number().int().min(0).max(120).optional().default(0),
  location: z.string().max(300).optional().default(""),
  availability: z.record(z.array(z.object({ start: z.string(), end: z.string() }))).optional(),
  minNoticeHours: z.number().int().min(0).max(168).optional().default(2),
  maxDaysAhead: z.number().int().min(1).max(365).optional().default(60),
  dailyLimit: z.number().int().min(0).max(50).optional().default(0),
  mailboxId: z.string().nullable().optional(),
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

  const parsed = CreateBookingTypeSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid booking type");
  }

  const slug = parsed.data.slug.toLowerCase().trim();
  const db = getDb();
  const existing = db.select().from(bookingTypes).where(eq(bookingTypes.slug, slug)).get();
  if (existing) {
    return apiError(409, "CONFLICT", `Booking slug "${slug}" is already taken`);
  }

  const row = {
    id: newId("bkt"),
    userId: auth.ctx.user.id,
    slug,
    title: parsed.data.title.trim(),
    description: parsed.data.description,
    durationMinutes: parsed.data.durationMinutes,
    bufferBeforeMin: parsed.data.bufferBeforeMin,
    bufferAfterMin: parsed.data.bufferAfterMin,
    location: parsed.data.location,
    availabilityJson: JSON.stringify(parsed.data.availability ?? DEFAULT_AVAILABILITY),
    minNoticeHours: parsed.data.minNoticeHours,
    maxDaysAhead: parsed.data.maxDaysAhead,
    dailyLimit: parsed.data.dailyLimit,
    active: true,
    mailboxId: parsed.data.mailboxId ?? null,
    createdAt: Date.now(),
  };

  db.insert(bookingTypes).values(row).run();
  return apiOk({ bookingType: { ...row, availability: JSON.parse(row.availabilityJson) } }, 201);
}

const PatchBookingTypeSchema = z.object({
  id: z.string().min(1),
  active: z.boolean().optional(),
  title: z.string().min(1).max(120).optional(),
  durationMinutes: z.number().int().min(15).max(240).optional(),
});

export async function PATCH(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "calendar:write" });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }
  const parsed = PatchBookingTypeSchema.safeParse(body);
  if (!parsed.success) return apiError(400, "VALIDATION_ERROR", "Invalid update");

  const db = getDb();
  const updates: Partial<typeof bookingTypes.$inferInsert> = {};
  if (parsed.data.active !== undefined) updates.active = parsed.data.active;
  if (parsed.data.title !== undefined) updates.title = parsed.data.title.trim();
  if (parsed.data.durationMinutes !== undefined) updates.durationMinutes = parsed.data.durationMinutes;

  const res = db
    .update(bookingTypes)
    .set(updates)
    .where(and(eq(bookingTypes.id, parsed.data.id), eq(bookingTypes.userId, auth.ctx.user.id)))
    .run();
  if (res.changes === 0) return apiError(404, "NOT_FOUND", "Booking type not found");
  return apiOk({ ok: true });
}

export async function DELETE(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "calendar:write" });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) return apiError(400, "VALIDATION_ERROR", "id query param is required");

  const db = getDb();
  const res = db
    .delete(bookingTypes)
    .where(and(eq(bookingTypes.id, id), eq(bookingTypes.userId, auth.ctx.user.id)))
    .run();
  if (res.changes === 0) return apiError(404, "NOT_FOUND", "Booking type not found");
  return apiOk({ deleted: true });
}
