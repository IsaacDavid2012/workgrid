import { and, eq } from "drizzle-orm";
import { getDb } from "@/db/index";
import { contacts } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { getRecentEmailsForContact } from "@/modules/contacts/service";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "contacts:read" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const c = db
    .select()
    .from(contacts)
    .where(and(eq(contacts.id, id), eq(contacts.userId, auth.ctx.user.id)))
    .get();
  if (!c) return apiError(404, "NOT_FOUND", "Contact not found");

  const items = getRecentEmailsForContact(auth.ctx.user.id, c.email);
  return apiOk({ items });
}
