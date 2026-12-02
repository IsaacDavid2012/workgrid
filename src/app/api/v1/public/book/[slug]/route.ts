import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { bookingTypes, users } from "@/db/schema";
import { apiError, apiOk, getClientIp } from "@/lib/http";
import { rateLimiter } from "@/lib/rate-limit";
import { createPublicBooking } from "@/modules/booking/service";
import { getBranding } from "@/modules/branding/service";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const db = getDb();
  const row = db
    .select({ bt: bookingTypes, hostName: users.displayName, hostTimeZone: users.timeZone })
    .from(bookingTypes)
    .innerJoin(users, eq(bookingTypes.userId, users.id))
    .where(and(eq(bookingTypes.slug, slug.toLowerCase()), eq(bookingTypes.active, true)))
    .get();

  if (!row) {
    return apiError(404, "NOT_FOUND", "Booking page not found");
  }

  return apiOk({
    bookingType: {
      slug: row.bt.slug,
      title: row.bt.title,
      description: row.bt.description,
      durationMinutes: row.bt.durationMinutes,
      location: row.bt.location,
      maxDaysAhead: row.bt.maxDaysAhead,
      hostName: row.hostName,
      hostTimeZone: row.hostTimeZone,
    },
    branding: getBranding(),
  });
}

const BookSchema = z.object({
  guestName: z.string().min(1).max(120),
  guestEmail: z.string().email().max(254),
  guestNotes: z.string().max(2000).optional().default(""),
  startsAt: z.number().int(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const ip = getClientIp(req);
  const rl = rateLimiter.check(`book:${ip}`, 5, 60_000);
  if (!rl.allowed) {
    return apiError(429, "RATE_LIMITED", "Too many booking submissions. Please wait.", undefined, {
      "Retry-After": String(rl.retryAfterSec),
    });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = BookSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid booking input");
  }

  const { slug } = await context.params;
  try {
    const result = await createPublicBooking({
      slug: slug.toLowerCase(),
      guestName: parsed.data.guestName,
      guestEmail: parsed.data.guestEmail,
      guestNotes: parsed.data.guestNotes,
      startsAt: parsed.data.startsAt,
    });
    return apiOk(
      {
        booking: {
          id: result.booking.id,
          startsAt: result.booking.startsAt,
          endsAt: result.booking.endsAt,
          status: result.booking.status,
        },
        cancelUrl: result.cancelUrl,
        cancelToken: result.cancelToken,
      },
      201,
    );
  } catch (err) {
    const status = (err as { status?: number }).status || 400;
    const code = status === 409 ? "CONFLICT" : status === 404 ? "NOT_FOUND" : "VALIDATION_ERROR";
    return apiError(status, code, err instanceof Error ? err.message : "Booking failed");
  }
}
