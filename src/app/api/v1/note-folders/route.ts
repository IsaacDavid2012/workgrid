import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { noteFolders } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { newId } from "@/lib/id";
import { authenticateRequest } from "@/modules/auth/guard";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "notes:read" });
  if (!auth.ok) return auth.response;

  const db = getDb();
  const items = db
    .select()
    .from(noteFolders)
    .where(eq(noteFolders.userId, auth.ctx.user.id))
    .orderBy(asc(noteFolders.sortOrder), asc(noteFolders.name))
    .all();

  return apiOk({ items });
}

const CreateSchema = z.object({
  name: z.string().min(1).max(80),
  parentId: z.string().nullable().optional(),
  icon: z.string().max(32).optional().default("folder"),
});

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "notes:write" });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }
  const parsed = CreateSchema.safeParse(body);
  if (!parsed.success) return apiError(400, "VALIDATION_ERROR", "Folder name is required");

  const db = getDb();
  const row = {
    id: newId("nfld"),
    userId: auth.ctx.user.id,
    parentId: parsed.data.parentId ?? null,
    name: parsed.data.name.trim(),
    icon: parsed.data.icon,
    sortOrder: 0,
    createdAt: Date.now(),
  };
  db.insert(noteFolders).values(row).run();
  return apiOk({ folder: row }, 201);
}

export async function DELETE(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "notes:write" });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) return apiError(400, "VALIDATION_ERROR", "id query param is required");

  const db = getDb();
  const res = db
    .delete(noteFolders)
    .where(and(eq(noteFolders.id, id), eq(noteFolders.userId, auth.ctx.user.id)))
    .run();
  if (res.changes === 0) return apiError(404, "NOT_FOUND", "Folder not found");
  return apiOk({ deleted: true });
}
