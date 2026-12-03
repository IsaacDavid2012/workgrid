import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { saveRssItemToNote } from "@/modules/rss/service";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "notes:write" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  let folderId: string | null = null;
  try {
    const body = (await req.json()) as { folderId?: string | null };
    folderId = body.folderId ?? null;
  } catch {
    // optional body
  }

  try {
    const result = saveRssItemToNote(auth.ctx.user.id, id, folderId);
    return apiOk(result, 201);
  } catch (err) {
    return apiError(404, "NOT_FOUND", err instanceof Error ? err.message : "RSS item not found");
  }
}
