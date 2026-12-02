import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { routingRules } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { newId } from "@/lib/id";
import { writeAuditLog } from "@/modules/auth/audit";
import { authenticateRequest } from "@/modules/auth/guard";
import { getAuthorizedMailbox } from "@/modules/mail/access";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "mail:read" });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const domainId = url.searchParams.get("domainId");
  const mailboxId = url.searchParams.get("mailboxId");
  const db = getDb();

  let items;
  if (domainId) {
    items = db
      .select()
      .from(routingRules)
      .where(eq(routingRules.domainId, domainId))
      .orderBy(asc(routingRules.priority))
      .all();
  } else if (mailboxId) {
    const mbx = getAuthorizedMailbox(auth.ctx, mailboxId);
    if (!mbx) return apiError(404, "NOT_FOUND", "Mailbox not found");
    items = db
      .select()
      .from(routingRules)
      .where(eq(routingRules.mailboxId, mailboxId))
      .orderBy(asc(routingRules.priority))
      .all();
  } else {
    items = db.select().from(routingRules).orderBy(asc(routingRules.priority)).all();
  }

  return apiOk({ items });
}

const CreateRuleSchema = z.object({
  scope: z.enum(["domain", "mailbox"]),
  domainId: z.string().nullable().optional(),
  mailboxId: z.string().nullable().optional(),
  name: z.string().min(1).max(80),
  enabled: z.boolean().optional().default(true),
  priority: z.number().int().min(1).max(10000).optional().default(100),
  matchField: z.enum(["to", "from", "subject", "header", "catch_all"]),
  matchOperator: z.enum(["equals", "contains", "ends_with", "starts_with", "wildcard"]),
  matchValue: z.string().min(1).max(255),
  action: z.enum(["store", "folder", "forward", "spam", "trash", "reject"]),
  targetMailboxId: z.string().nullable().optional(),
  targetFolderId: z.string().nullable().optional(),
  forwardTo: z.string().email().nullable().optional(),
  keepCopy: z.boolean().optional().default(true),
  rejectReason: z.string().max(200).nullable().optional(),
});

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "mail:write" });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = CreateRuleSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid routing rule");
  }

  if (parsed.data.scope === "domain" && auth.ctx.user.role !== "admin") {
    return apiError(403, "FORBIDDEN", "Only admins can create domain routing rules");
  }
  if (parsed.data.scope === "mailbox") {
    if (!parsed.data.mailboxId || !getAuthorizedMailbox(auth.ctx, parsed.data.mailboxId, true)) {
      return apiError(403, "FORBIDDEN", "No write access to target mailbox");
    }
  }

  const db = getDb();
  const row = {
    id: newId("rul"),
    scope: parsed.data.scope,
    domainId: parsed.data.domainId ?? null,
    mailboxId: parsed.data.mailboxId ?? null,
    name: parsed.data.name.trim(),
    enabled: parsed.data.enabled,
    priority: parsed.data.priority,
    matchField: parsed.data.matchField,
    matchOperator: parsed.data.matchOperator,
    matchValue: parsed.data.matchValue.trim(),
    action: parsed.data.action,
    targetMailboxId: parsed.data.targetMailboxId ?? null,
    targetFolderId: parsed.data.targetFolderId ?? null,
    forwardTo: parsed.data.forwardTo ?? null,
    keepCopy: parsed.data.keepCopy,
    rejectReason: parsed.data.rejectReason ?? null,
    matchCount: 0,
    lastMatchedAt: null,
  };

  db.insert(routingRules).values(row).run();

  writeAuditLog({
    userId: auth.ctx.user.id,
    actorType: auth.ctx.authType === "api_key" ? "api_key" : "user",
    action: "mail.routing_rule_created",
    targetType: "routing_rule",
    targetId: row.id,
    ip: auth.ctx.ip,
    metadata: { name: row.name, scope: row.scope, action: row.action },
  });

  return apiOk({ rule: row }, 201);
}

const PatchRuleSchema = z.object({
  id: z.string().min(1),
  enabled: z.boolean().optional(),
  priority: z.number().int().min(1).max(10000).optional(),
});

export async function PATCH(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "mail:write" });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = PatchRuleSchema.safeParse(body);
  if (!parsed.success) return apiError(400, "VALIDATION_ERROR", "Invalid update");

  const db = getDb();
  const existing = db.select().from(routingRules).where(eq(routingRules.id, parsed.data.id)).get();
  if (!existing) return apiError(404, "NOT_FOUND", "Rule not found");

  if (existing.scope === "domain" && auth.ctx.user.role !== "admin") {
    return apiError(403, "FORBIDDEN", "Only admins can modify domain rules");
  }

  const updates: Partial<typeof routingRules.$inferInsert> = {};
  if (parsed.data.enabled !== undefined) updates.enabled = parsed.data.enabled;
  if (parsed.data.priority !== undefined) updates.priority = parsed.data.priority;

  db.update(routingRules).set(updates).where(eq(routingRules.id, existing.id)).run();
  return apiOk({ ok: true });
}

export async function DELETE(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "mail:write" });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) return apiError(400, "VALIDATION_ERROR", "id query param is required");

  const db = getDb();
  const existing = db.select().from(routingRules).where(eq(routingRules.id, id)).get();
  if (!existing) return apiError(404, "NOT_FOUND", "Rule not found");

  if (existing.scope === "domain" && auth.ctx.user.role !== "admin") {
    return apiError(403, "FORBIDDEN", "Only admins can delete domain rules");
  }

  db.delete(routingRules).where(eq(routingRules.id, id)).run();
  return apiOk({ deleted: true });
}
