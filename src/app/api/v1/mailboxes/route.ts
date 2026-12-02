import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { domains, mailboxes } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { newId } from "@/lib/id";
import { writeAuditLog } from "@/modules/auth/audit";
import { authenticateRequest } from "@/modules/auth/guard";
import { listUserMailboxes } from "@/modules/mail/access";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "mail:read" });
  if (!auth.ok) return auth.response;

  const items = listUserMailboxes(auth.ctx).map((m) => ({
    id: m.mailbox.id,
    domainId: m.mailbox.domainId,
    hostname: m.domain.hostname,
    localPart: m.mailbox.localPart,
    address: m.address,
    displayName: m.mailbox.displayName,
    type: m.mailbox.type,
    memberRole: m.memberRole,
    disabled: m.mailbox.disabled,
    createdAt: m.mailbox.createdAt,
  }));

  return apiOk({ items });
}

const CreateMailboxSchema = z.object({
  domainId: z.string().min(1),
  localPart: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9._-]+$/i, "Local part may only contain letters, digits, dots, hyphens, underscores"),
  displayName: z.string().min(1).max(80),
  type: z.enum(["personal", "shared"]).optional().default("personal"),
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

  const parsed = CreateMailboxSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid mailbox");
  }

  const db = getDb();
  const domain = db.select().from(domains).where(eq(domains.id, parsed.data.domainId)).get();
  if (!domain) {
    return apiError(404, "NOT_FOUND", "Domain not found");
  }

  const localPart = parsed.data.localPart.toLowerCase().trim();
  const existing = db
    .select()
    .from(mailboxes)
    .where(and(eq(mailboxes.domainId, domain.id), eq(mailboxes.localPart, localPart)))
    .get();
  if (existing) {
    return apiError(409, "CONFLICT", `${localPart}@${domain.hostname} already exists`);
  }

  const row = {
    id: newId("mbx"),
    domainId: domain.id,
    ownerUserId: auth.ctx.user.id,
    localPart,
    displayName: parsed.data.displayName.trim(),
    type: parsed.data.type,
    signatureHtml: "",
    autoReplyJson: null,
    disabled: false,
    createdAt: Date.now(),
  };

  db.insert(mailboxes).values(row).run();

  writeAuditLog({
    userId: auth.ctx.user.id,
    actorType: auth.ctx.authType === "api_key" ? "api_key" : "user",
    action: "mail.mailbox_created",
    targetType: "mailbox",
    targetId: row.id,
    ip: auth.ctx.ip,
    metadata: { address: `${localPart}@${domain.hostname}` },
  });

  return apiOk(
    {
      mailbox: {
        ...row,
        hostname: domain.hostname,
        address: `${localPart}@${domain.hostname}`,
      },
    },
    201,
  );
}
