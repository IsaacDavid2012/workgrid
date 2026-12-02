import { eq } from "drizzle-orm";
import { getDb } from "@/db/index";
import { domains } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { checkDomainDnsHealth } from "@/modules/mail/dns";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = authenticateRequest(req, { requiredScope: "mail:read" });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const domain = db.select().from(domains).where(eq(domains.id, id)).get();
  if (!domain) {
    return apiError(404, "NOT_FOUND", "Domain not found");
  }

  const health = await checkDomainDnsHealth({
    hostname: domain.hostname,
    dkimSelector: domain.dkimSelector,
    dkimPublicKey: domain.dkimPublicKey,
    receivingMode: domain.receivingMode,
  });

  return apiOk(health);
}
