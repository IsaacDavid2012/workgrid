import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { rssItems } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";

export const dynamic = "force-dynamic";

const PatchSchema = z.object({
  isRead: z.boolean().optional(),
  isStarred: z.boolean().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "rss:write" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }
  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) return apiError(400, "VALIDATION_ERROR", "Invalid update");

  const updates: Partial<typeof rssItems.$inferInsert> = {};
  if (parsed.data.isRead !== undefined) updates.isRead = parsed.data.isRead;
  if (parsed.data.isStarred !== undefined) updates.isStarred = parsed.data.isStarred;

  const db = getDb();
  const res = db
    .update(rssItems)
    .set(updates)
    .where(and(eq(rssItems.id, id), eq(rssItems.userId, auth.ctx.user.id)))
    .run();

  if (res.changes === 0) return apiError(404, "NOT_FOUND", "RSS item not found");
  return apiOk({ ok: true });
}
