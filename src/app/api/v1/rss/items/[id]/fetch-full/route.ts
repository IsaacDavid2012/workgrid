import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { fetchFullArticleText } from "@/modules/rss/service";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "rss:write" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  try {
    const fullTextHtml = await fetchFullArticleText(auth.ctx.user.id, id);
    return apiOk({ fullTextHtml });
  } catch (err) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      err instanceof Error ? err.message : "Failed to extract full text",
    );
  }
}
