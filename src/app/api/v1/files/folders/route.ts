import { z } from "zod";
import { getDb } from "@/db/index";
import { driveItems } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { newId } from "@/lib/id";
import { authenticateRequest } from "@/modules/auth/guard";

export const dynamic = "force-dynamic";

const FolderSchema = z.object({
  name: z.string().min(1).max(120),
  parentId: z.string().nullable().optional(),
});

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "files:write" });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }
  const parsed = FolderSchema.safeParse(body);
  if (!parsed.success) return apiError(400, "VALIDATION_ERROR", "Folder name is required");

  const now = Date.now();
  const row = {
    id: newId("fil"),
    userId: auth.ctx.user.id,
    parentId: parsed.data.parentId ?? null,
    kind: "folder" as const,
    name: parsed.data.name.trim(),
    contentType: "inode/directory",
    sizeBytes: 0,
    blobKey: null,
    shareToken: null,
    sharePasswordHash: null,
    shareExpiresAt: null,
    trashedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  const db = getDb();
  db.insert(driveItems).values(row).run();
  return apiOk({ folder: row }, 201);
}
