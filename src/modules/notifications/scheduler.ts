import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "../../db/index";
import { mailboxes, messages, users } from "../../db/schema";
import { listExpandedEventsForUser } from "../calendar/recurrence";
import { formatDateYmd, formatTimeHm, safeTimeZone, wallClockToUtcMs } from "../calendar/tz";
import { getOrCreateNotificationPrefs, notifyUser } from "./service";

/**
 * Evaluates Daily Morning Digests and Calendar Event Proximity Reminders (default 2h / 30m / 5m).
 * Intended to run every 30 seconds inside the single-container worker.
 * Deduplicated via `notifications.dedupe_key` so container restarts never double-notify.
 */
export async function runNotificationSchedulerTick(nowMs = Date.now()): Promise<{
  digestsSent: number;
  remindersSent: number;
}> {
  const db = getDb();
  const activeUsers = db.select().from(users).where(eq(users.disabled, false)).all();

  let digestsSent = 0;
  let remindersSent = 0;

  for (const user of activeUsers) {
    try {
    const prefs = getOrCreateNotificationPrefs(user.id);
    const tz = safeTimeZone(user.timeZone);

    // 1. Daily Morning Digest (default 08:00 in user's IANA timezone)
    if (prefs.dailyDigestEnabled) {
      const currentHm = formatTimeHm(nowMs, tz);
      const todayYmd = formatDateYmd(nowMs, tz);
      const targetHm = prefs.dailyDigestTime || "08:00";

      // Fire within a 10-minute grace window at or after targetHm on that day
      if (currentHm >= targetHm) {
        const [th, tm] = targetHm.split(":").map(Number);
        const [ch, cm] = currentHm.split(":").map(Number);
        const diffMin = (ch! * 60 + cm!) - (th! * 60 + tm!);
        if (diffMin >= 0 && diffMin <= 10) {
          const dedupeKey = `digest:${user.id}:${todayYmd}`;
          const [y, m, d] = todayYmd.split("-").map(Number);
          const dayStart = wallClockToUtcMs({ year: y!, month: m!, day: d!, hour: 0, minute: 0 }, tz);
          const dayEnd = dayStart + 24 * 60 * 60 * 1000;

          const todayEvents = listExpandedEventsForUser(user.id, dayStart, dayEnd);

          // Count unread inbox emails across user's mailboxes
          const userMbx = db
            .select({ id: mailboxes.id })
            .from(mailboxes)
            .where(eq(mailboxes.ownerUserId, user.id))
            .all();

          let unreadCount = 0;
          let topSubjects: string[] = [];
          if (userMbx.length > 0) {
            const unreadMsgs = db
              .select({ subject: messages.subject })
              .from(messages)
              .where(
                and(
                  inArray(
                    messages.mailboxId,
                    userMbx.map((b) => b.id),
                  ),
                  eq(messages.status, "received"),
                  eq(messages.isRead, false),
                ),
              )
              .orderBy(desc(messages.createdAt))
              .limit(10)
              .all();
            unreadCount = unreadMsgs.length;
            topSubjects = unreadMsgs.slice(0, 3).map((x) => x.subject || "(no subject)");
          }

          const eventPart =
            todayEvents.length === 0
              ? "No events scheduled today"
              : `${todayEvents.length} event(s): ${todayEvents
                  .slice(0, 3)
                  .map((e) => (e.allDay ? `${e.title} (all-day)` : `${formatTimeHm(e.startsAt, tz)} ${e.title}`))
                  .join(", ")}`;

          const mailPart =
            unreadCount === 0
              ? "0 unread emails"
              : `${unreadCount} unread email(s)${topSubjects.length ? ` (${topSubjects.join("; ")})` : ""}`;

          const sentId = await notifyUser({
            userId: user.id,
            type: "daily_digest",
            title: `Daily Brief · ${todayYmd}`,
            body: `${eventPart} · ${mailPart}`,
            linkUrl: "/calendar",
            dedupeKey,
          });
          if (sentId) digestsSent += 1;
        }
      }
    }

    // 2. Event Proximity Reminders (default 120m, 30m, 5m before timed events)
    let defaultOffsets: number[] = [120, 30, 5];
    try {
      const parsed = JSON.parse(prefs.eventRemindersJson);
      if (Array.isArray(parsed)) {
        defaultOffsets = parsed.filter((n): n is number => typeof n === "number" && Number.isFinite(n));
      }
    } catch {
      defaultOffsets = [120, 30, 5];
    }
    const maxOffsetMin = Math.max(120, ...defaultOffsets, 0);
    const lookaheadEnd = nowMs + (maxOffsetMin + 5) * 60 * 1000;
    const upcoming = listExpandedEventsForUser(user.id, nowMs, lookaheadEnd);

    for (const occ of upcoming) {
      if (occ.allDay && prefs.skipAllDayReminders) continue;
      if (occ.startsAt <= nowMs) continue;

      const offsets = occ.reminderOffsets.length > 0 ? occ.reminderOffsets : defaultOffsets;
      const minsUntil = (occ.startsAt - nowMs) / 60_000;

      for (const offsetMin of offsets) {
        // Trigger when within [offsetMin - 1, offsetMin] minutes before start
        if (minsUntil <= offsetMin && minsUntil >= Math.max(0, offsetMin - 1.5)) {
          const dedupeKey = `evt:${occ.eventId}:${occ.startsAt}:${offsetMin}`;
          const label =
            offsetMin >= 60
              ? `in ${Math.round(offsetMin / 60)} hour${offsetMin >= 120 ? "s" : ""}`
              : `in ${offsetMin} minutes`;

          const sentId = await notifyUser({
            userId: user.id,
            type: "event_reminder",
            title: `${occ.title} (${label})`,
            body: `${formatTimeHm(occ.startsAt, tz)}${occ.location ? ` · ${occ.location}` : ""}`,
            linkUrl: `/calendar?date=${formatDateYmd(occ.startsAt, tz)}`,
            dedupeKey,
          });
          if (sentId) remindersSent += 1;
        }
      }
    }
    } catch (err) {
      console.error(`[scheduler] Notification tick failed for user ${user.id}:`, err);
    }
  }

  return { digestsSent, remindersSent };
}
