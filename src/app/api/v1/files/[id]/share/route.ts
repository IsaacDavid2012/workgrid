import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { driveItems } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { configureDriveShare } from "@/modules/files/drive";

export const dynamic = "force-dynamic";

const ShareSchema = z.object({
  password: z.string().min(4).max(128).nullable().optional(),
  expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "files:write" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    // empty body allowed
  }
  const parsed = ShareSchema.safeParse(body);
  if (!parsed.success) return apiError(400, "VALIDATION_ERROR", "Invalid share parameters");

  try {
    const res = await configureDriveShare({
      userId: auth.ctx.user.id,
      itemId: id,
      password: parsed.data.password,
      expiresInDays: parsed.data.expiresInDays,
    });
    return apiOk(res);
  } catch (err) {
    return apiError(404, "NOT_FOUND", err instanceof Error ? err.message : "File not found");
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "files:write" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const res = db
    .update(driveItems)
    .set({ shareToken: null, sharePasswordHash: null, shareExpiresAt: null, updatedAt: Date.now() })
    .where(and(eq(driveItems.id, id), eq(driveItems.userId, auth.ctx.user.id)))
    .run();
  if (res.changes === 0) return apiError(404, "NOT_FOUND", "File not found");
  return apiOk({ shared: false });
}
