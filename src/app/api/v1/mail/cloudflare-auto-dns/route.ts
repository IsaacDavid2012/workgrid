import { desc } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { domains } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { writeAuditLog } from "@/modules/auth/audit";
import { authenticateRequest } from "@/modules/auth/guard";
import { applyDnsRecordsToCloudflare } from "@/modules/mail/setup-helper";

export const dynamic = "force-dynamic";

const CloudflareAutoDnsSchema = z.object({
  apiToken: z.string().min(10).max(256),
  hostname: z.string().min(3).max(253).optional(),
  records: z
    .array(
      z.object({
        type: z.enum(["TXT", "MX", "CNAME"]),
        name: z.string().min(1).max(253),
        value: z.string().min(1).max(2048),
        priority: z.number().int().min(0).max(65535).optional(),
      }),
    )
    .min(1)
    .max(20),
});

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requireAdmin: true, allowApiKey: false });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = CloudflareAutoDnsSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message || "Invalid Cloudflare DNS request",
    );
  }

  const db = getDb();
  const primaryDomain = db.select().from(domains).orderBy(desc(domains.createdAt)).get();
  const hostname = parsed.data.hostname || primaryDomain?.hostname;
  if (!hostname) {
    return apiError(400, "VALIDATION_ERROR", "No domain configured yet.");
  }

  const result = await applyDnsRecordsToCloudflare({
    apiToken: parsed.data.apiToken,
    hostname,
    records: parsed.data.records,
  });

  writeAuditLog({
    userId: auth.ctx.user.id,
    actorType: "user",
    action: "mail.cloudflare_auto_dns",
    targetType: "domain",
    targetId: primaryDomain?.id || hostname,
    ip: auth.ctx.ip,
    metadata: {
      zoneName: result.zoneName || null,
      created: result.created,
      updated: result.updated,
      errorCount: result.errors.length,
    },
  });

  if (!result.ok) {
    return apiError(400, "VALIDATION_ERROR", result.errors.join("; "));
  }

  return apiOk(result);
}
