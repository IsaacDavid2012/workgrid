import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db/index";
import { calendarEvents, notificationPrefs } from "@/db/schema";
import { serializeEventsToIcs } from "@/modules/calendar/ics";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token: rawParam } = await context.params;
  const token = rawParam.replace(/\.ics$/i, "").trim();
  if (!token) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const db = getDb();
  const pref = db
    .select()
    .from(notificationPrefs)
    .where(eq(notificationPrefs.calendarFeedToken, token))
    .get();

  if (!pref) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const events = db
    .select()
    .from(calendarEvents)
    .where(eq(calendarEvents.userId, pref.userId))
    .all();

  const ics = serializeEventsToIcs(events, { method: "PUBLISH" });
  return new NextResponse(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="workgrid.ics"',
      "Cache-Control": "private, max-age=60",
    },
  });
}
