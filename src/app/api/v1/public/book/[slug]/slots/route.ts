import { and, eq } from "drizzle-orm";
import { getDb } from "@/db/index";
import { bookingTypes, users } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { computeAvailableSlots } from "@/modules/booking/service";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const url = new URL(req.url);
  const dateYmd = url.searchParams.get("date") || "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateYmd)) {
    return apiError(400, "VALIDATION_ERROR", "date query parameter (YYYY-MM-DD) is required");
  }

  const db = getDb();
  const row = db
    .select({ bt: bookingTypes, hostTimeZone: users.timeZone })
    .from(bookingTypes)
    .innerJoin(users, eq(bookingTypes.userId, users.id))
    .where(and(eq(bookingTypes.slug, slug.toLowerCase()), eq(bookingTypes.active, true)))
    .get();

  if (!row) return apiError(404, "NOT_FOUND", "Booking page not found");

  const slots = computeAvailableSlots({
    bookingType: row.bt,
    hostTimeZone: row.hostTimeZone,
    dateYmd,
  });

  return apiOk({ date: dateYmd, hostTimeZone: row.hostTimeZone, slots });
}
