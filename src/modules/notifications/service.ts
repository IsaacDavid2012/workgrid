import * as webpushMod from "web-push";
const webpush =
  (webpushMod as unknown as { default?: typeof webpushMod }).default ?? webpushMod;
import { eq } from "drizzle-orm";
import { getDb } from "../../db/index";
import {
  notificationPrefs,
  notifications,
  pushSubscriptions,
  type NotificationPrefRow,
} from "../../db/schema";
import { randomToken } from "../../lib/crypto";
import { newId } from "../../lib/id";
import { wsHub } from "../ws/hub";
import { ensureVapidKeys } from "./vapid";

export function getOrCreateNotificationPrefs(userId: string): NotificationPrefRow {
  const db = getDb();
  const existing = db
    .select()
    .from(notificationPrefs)
    .where(eq(notificationPrefs.userId, userId))
    .get();
  if (existing) return existing;

  const row: NotificationPrefRow = {
    userId,
    dailyDigestEnabled: true,
    dailyDigestTime: "08:00",
    eventRemindersJson: "[120,30,5]",
    newMailPush: true,
    skipAllDayReminders: true,
    calendarFeedToken: randomToken(24),
  };

  db.insert(notificationPrefs).values(row).onConflictDoNothing().run();
  return (
    db.select().from(notificationPrefs).where(eq(notificationPrefs.userId, userId)).get() ?? row
  );
}

export interface NotifyInput {
  userId: string;
  type: string;
  title: string;
  body: string;
  linkUrl?: string;
  dedupeKey?: string;
  sendPush?: boolean;
}

/**
 * Creates a persistent in-app notification (deduplicated via `dedupeKey` when provided),
 * pushes it over WebSocket `/api/ws`, and delivers Web Push (VAPID) to subscribed devices.
 * Returns null if deduplicated (already sent).
 */
export async function notifyUser(input: NotifyInput): Promise<string | null> {
  const db = getDb();
  const id = newId("ntf");
  const now = Date.now();

  if (input.dedupeKey) {
    const existing = db
      .select({ id: notifications.id })
      .from(notifications)
      .where(eq(notifications.dedupeKey, input.dedupeKey))
      .get();
    if (existing) return null;
  }

  try {
    db.insert(notifications)
      .values({
        id,
        userId: input.userId,
        type: input.type,
        title: input.title,
        body: input.body,
        linkUrl: input.linkUrl ?? "",
        dedupeKey: input.dedupeKey ?? null,
        readAt: null,
        createdAt: now,
      })
      .run();
  } catch {
    // Unique constraint on dedupe_key raced -> already sent
    return null;
  }

  // Real-time WebSocket push
  wsHub.sendToUser(input.userId, {
    type: "notification.new",
    payload: {
      id,
      type: input.type,
      title: input.title,
      body: input.body,
      linkUrl: input.linkUrl ?? "",
      createdAt: now,
    },
  });

  // Web Push delivery (VAPID)
  if (input.sendPush !== false) {
    const subs = db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, input.userId))
      .all();

    if (subs.length > 0) {
      ensureVapidKeys();
      const pushPayload = JSON.stringify({
        title: input.title,
        body: input.body,
        url: input.linkUrl || "/",
        type: input.type,
      });

      await Promise.all(
        subs.map(async (sub) => {
          try {
            await webpush.sendNotification(
              {
                endpoint: sub.endpoint,
                keys: { p256dh: sub.p256dh, auth: sub.auth },
              },
              pushPayload,
            );
          } catch (err) {
            const statusCode = (err as { statusCode?: number }).statusCode;
            if (statusCode === 404 || statusCode === 410) {
              db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id)).run();
            }
          }
        }),
      );
    }
  }

  return id;
}
