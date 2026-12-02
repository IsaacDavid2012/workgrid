import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { pushSubscriptions } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { newId } from "@/lib/id";
import { authenticateRequest } from "@/modules/auth/guard";

export const dynamic = "force-dynamic";

const SubscribeSchema = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({
    p256dh: z.string().min(10).max(500),
    auth: z.string().min(10).max(500),
  }),
});

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { allowApiKey: false });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = SubscribeSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", "Invalid Web Push subscription");
  }

  const db = getDb();
  const existing = db
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.endpoint, parsed.data.endpoint))
    .get();

  if (existing) {
    db.update(pushSubscriptions)
      .set({
        userId: auth.ctx.user.id,
        p256dh: parsed.data.keys.p256dh,
        auth: parsed.data.keys.auth,
        userAgent: (req.headers.get("user-agent") || "").slice(0, 300),
      })
      .where(eq(pushSubscriptions.id, existing.id))
      .run();
    return apiOk({ subscribed: true, id: existing.id });
  }

  const id = newId("psh");
  db.insert(pushSubscriptions)
    .values({
      id,
      userId: auth.ctx.user.id,
      endpoint: parsed.data.endpoint,
      p256dh: parsed.data.keys.p256dh,
      auth: parsed.data.keys.auth,
      userAgent: (req.headers.get("user-agent") || "").slice(0, 300),
      createdAt: Date.now(),
    })
    .run();

  return apiOk({ subscribed: true, id }, 201);
}

const UnsubscribeSchema = z.object({ endpoint: z.string().url() });

export async function DELETE(req: Request) {
  const auth = authenticateRequest(req, { allowApiKey: false });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }
  const parsed = UnsubscribeSchema.safeParse(body);
  if (!parsed.success) return apiError(400, "VALIDATION_ERROR", "endpoint is required");

  const db = getDb();
  db.delete(pushSubscriptions)
    .where(
      and(
        eq(pushSubscriptions.userId, auth.ctx.user.id),
        eq(pushSubscriptions.endpoint, parsed.data.endpoint),
      ),
    )
    .run();

  return apiOk({ unsubscribed: true });
}
