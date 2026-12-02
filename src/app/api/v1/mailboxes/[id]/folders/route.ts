import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { folders } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { newId } from "@/lib/id";
import { authenticateRequest } from "@/modules/auth/guard";
import { getAuthorizedMailbox } from "@/modules/mail/access";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "mail:read" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const mbx = getAuthorizedMailbox(auth.ctx, id);
  if (!mbx) return apiError(404, "NOT_FOUND", "Mailbox not found");

  const db = getDb();
  const items = db
    .select()
    .from(folders)
    .where(eq(folders.mailboxId, id))
    .orderBy(asc(folders.sortOrder), asc(folders.name))
    .all();

  return apiOk({ items });
}

const CreateFolderSchema = z.object({
  name: z.string().min(1).max(64),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().default("#64748b"),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "mail:write" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const mbx = getAuthorizedMailbox(auth.ctx, id, true);
  if (!mbx) return apiError(404, "NOT_FOUND", "Mailbox not found");

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = CreateFolderSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", "Valid folder name is required");
  }

  const db = getDb();
  const row = {
    id: newId("fld"),
    mailboxId: id,
    name: parsed.data.name.trim(),
    color: parsed.data.color,
    sortOrder: 0,
    createdAt: Date.now(),
  };

  try {
    db.insert(folders).values(row).run();
  } catch {
    return apiError(409, "CONFLICT", "Folder with that name already exists");
  }

  return apiOk({ folder: row }, 201);
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "mail:write" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const mbx = getAuthorizedMailbox(auth.ctx, id, true);
  if (!mbx) return apiError(404, "NOT_FOUND", "Mailbox not found");

  const url = new URL(req.url);
  const folderId = url.searchParams.get("folderId");
  if (!folderId) return apiError(400, "VALIDATION_ERROR", "folderId query param is required");

  const db = getDb();
  const res = db
    .delete(folders)
    .where(and(eq(folders.id, folderId), eq(folders.mailboxId, id)))
    .run();
  if (res.changes === 0) return apiError(404, "NOT_FOUND", "Folder not found");

  return apiOk({ deleted: true });
}
