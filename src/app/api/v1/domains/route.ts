import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { domains } from "@/db/schema";
import { encryptSecret } from "@/lib/crypto";
import { apiError, apiOk } from "@/lib/http";
import { newId } from "@/lib/id";
import { writeAuditLog } from "@/modules/auth/audit";
import { authenticateRequest } from "@/modules/auth/guard";
import { generateDkimKeyPair } from "@/modules/mail/dns";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "mail:read" });
  if (!auth.ok) return auth.response;

  const db = getDb();
  const rows = db
    .select({
      id: domains.id,
      hostname: domains.hostname,
      status: domains.status,
      receivingMode: domains.receivingMode,
      sendingMode: domains.sendingMode,
      dkimSelector: domains.dkimSelector,
      dkimPublicKey: domains.dkimPublicKey,
      createdAt: domains.createdAt,
    })
    .from(domains)
    .orderBy(desc(domains.createdAt))
    .all();

  return apiOk({ items: rows });
}

const CreateDomainSchema = z.object({
  hostname: z
    .string()
    .min(3)
    .max(253)
    .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i, "Invalid domain hostname"),
  receivingMode: z.enum(["smtp", "relay", "resend", "ses"]).optional().default("relay"),
  sendingMode: z.enum(["smtp", "resend", "ses"]).optional().default("smtp"),
  dkimSelector: z.string().min(1).max(32).regex(/^[a-z0-9_-]+$/i).optional().default("workgrid"),
});

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requireAdmin: true });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = CreateDomainSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid domain");
  }

  const hostname = parsed.data.hostname.toLowerCase().trim();
  const db = getDb();
  const existing = db.select().from(domains).where(eq(domains.hostname, hostname)).get();
  if (existing) {
    return apiError(409, "CONFLICT", `Domain ${hostname} already exists`);
  }

  const { privateKeyPem, publicKeyBase64 } = generateDkimKeyPair();
  const row = {
    id: newId("dom"),
    hostname,
    status: "active" as const,
    receivingMode: parsed.data.receivingMode,
    sendingMode: parsed.data.sendingMode,
    dkimSelector: parsed.data.dkimSelector,
    dkimPrivateKeyEnc: encryptSecret(privateKeyPem),
    dkimPublicKey: publicKeyBase64,
    createdAt: Date.now(),
  };

  db.insert(domains).values(row).run();

  writeAuditLog({
    userId: auth.ctx.user.id,
    actorType: auth.ctx.authType === "api_key" ? "api_key" : "user",
    action: "mail.domain_created",
    targetType: "domain",
    targetId: row.id,
    ip: auth.ctx.ip,
    metadata: { hostname },
  });

  return apiOk(
    {
      domain: {
        id: row.id,
        hostname: row.hostname,
        status: row.status,
        receivingMode: row.receivingMode,
        sendingMode: row.sendingMode,
        dkimSelector: row.dkimSelector,
        dkimPublicKey: row.dkimPublicKey,
        createdAt: row.createdAt,
      },
    },
    201,
  );
}
