import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { getDb } from "@/db/index";
import { bookingTypes, users } from "@/db/schema";
import { getBranding } from "@/modules/branding/service";
import { PublicBookingClient } from "./PublicBookingClient";

export const dynamic = "force-dynamic";

export default async function PublicBookingPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const db = getDb();
  const row = db
    .select({ bt: bookingTypes, hostName: users.displayName, hostTimeZone: users.timeZone })
    .from(bookingTypes)
    .innerJoin(users, eq(bookingTypes.userId, users.id))
    .where(and(eq(bookingTypes.slug, slug.toLowerCase()), eq(bookingTypes.active, true)))
    .get();

  if (!row) notFound();

  const branding = getBranding();

  return (
    <PublicBookingClient
      branding={branding}
      bookingType={{
        slug: row.bt.slug,
        title: row.bt.title,
        description: row.bt.description,
        durationMinutes: row.bt.durationMinutes,
        location: row.bt.location,
        hostName: row.hostName,
        hostTimeZone: row.hostTimeZone,
      }}
    />
  );
}
