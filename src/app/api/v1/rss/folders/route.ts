import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { rssFolders } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { newId } from "@/lib/id";
import { authenticateRequest } from "@/modules/auth/guard";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "rss:read" });
  if (!auth.ok) return auth.response;

  const db = getDb();
  const items = db
    .select()
    .from(rssFolders)
    .where(eq(rssFolders.userId, auth.ctx.user.id))
    .orderBy(asc(rssFolders.sortOrder), asc(rssFolders.name))
    .all();

  return apiOk({ items });
}

const CreateSchema = z.object({ name: z.string().min(1).max(80) });

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "rss:write" });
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
    id: newId("rfld"),
    userId: auth.ctx.user.id,
    name: parsed.data.name.trim(),
    sortOrder: 0,
    createdAt: Date.now(),
  };
  try {
    db.insert(rssFolders).values(row).run();
  } catch {
    return apiError(409, "CONFLICT", "RSS folder already exists");
  }
  return apiOk({ folder: row }, 201);
}

export async function DELETE(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "rss:write" });
  if (!auth.ok) return auth.response;

  const id = new URL(req.url).searchParams.get("id");
  if (!id) return apiError(400, "VALIDATION_ERROR", "id query param is required");

  const db = getDb();
  const res = db
    .delete(rssFolders)
    .where(and(eq(rssFolders.id, id), eq(rssFolders.userId, auth.ctx.user.id)))
    .run();
  if (res.changes === 0) return apiError(404, "NOT_FOUND", "Folder not found");
  return apiOk({ deleted: true });
}
