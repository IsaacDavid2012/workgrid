import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { notificationPrefs, users } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { isValidTimeZone } from "@/modules/calendar/tz";
import { getOrCreateNotificationPrefs } from "@/modules/notifications/service";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req);
  if (!auth.ok) return auth.response;

  const prefs = getOrCreateNotificationPrefs(auth.ctx.user.id);
  return apiOk({
    prefs: {
      dailyDigestEnabled: prefs.dailyDigestEnabled,
      dailyDigestTime: prefs.dailyDigestTime,
      eventReminders: JSON.parse(prefs.eventRemindersJson) as number[],
      newMailPush: prefs.newMailPush,
      skipAllDayReminders: prefs.skipAllDayReminders,
      calendarFeedToken: prefs.calendarFeedToken,
      timeZone: auth.ctx.user.timeZone,
    },
  });
}

const PatchPrefsSchema = z.object({
  dailyDigestEnabled: z.boolean().optional(),
  dailyDigestTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM 24-hour format")
    .optional(),
  eventReminders: z.array(z.number().int().min(0).max(10080)).max(10).optional(),
  newMailPush: z.boolean().optional(),
  skipAllDayReminders: z.boolean().optional(),
  timeZone: z.string().max(64).optional(),
});

export async function PATCH(req: Request) {
  const auth = authenticateRequest(req);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = PatchPrefsSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid preferences");
  }

  getOrCreateNotificationPrefs(auth.ctx.user.id);
  const db = getDb();

  if (parsed.data.timeZone) {
    if (!isValidTimeZone(parsed.data.timeZone)) {
      return apiError(400, "VALIDATION_ERROR", "Invalid IANA timeZone");
    }
    db.update(users)
      .set({ timeZone: parsed.data.timeZone, updatedAt: Date.now() })
      .where(eq(users.id, auth.ctx.user.id))
      .run();
  }

  const updates: Partial<typeof notificationPrefs.$inferInsert> = {};
  if (parsed.data.dailyDigestEnabled !== undefined) {
    updates.dailyDigestEnabled = parsed.data.dailyDigestEnabled;
  }
  if (parsed.data.dailyDigestTime !== undefined) {
    updates.dailyDigestTime = parsed.data.dailyDigestTime;
  }
  if (parsed.data.eventReminders !== undefined) {
    updates.eventRemindersJson = JSON.stringify(parsed.data.eventReminders);
  }
  if (parsed.data.newMailPush !== undefined) {
    updates.newMailPush = parsed.data.newMailPush;
  }
  if (parsed.data.skipAllDayReminders !== undefined) {
    updates.skipAllDayReminders = parsed.data.skipAllDayReminders;
  }

  if (Object.keys(updates).length > 0) {
    db.update(notificationPrefs)
      .set(updates)
      .where(eq(notificationPrefs.userId, auth.ctx.user.id))
      .run();
  }

  const updated = getOrCreateNotificationPrefs(auth.ctx.user.id);
  return apiOk({
    prefs: {
      dailyDigestEnabled: updated.dailyDigestEnabled,
      dailyDigestTime: updated.dailyDigestTime,
      eventReminders: JSON.parse(updated.eventRemindersJson) as number[],
      newMailPush: updated.newMailPush,
      skipAllDayReminders: updated.skipAllDayReminders,
      calendarFeedToken: updated.calendarFeedToken,
      timeZone: parsed.data.timeZone || auth.ctx.user.timeZone,
    },
  });
}
