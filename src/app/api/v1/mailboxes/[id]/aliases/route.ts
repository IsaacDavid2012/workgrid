import crypto from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { mailboxAliases } from "@/db/schema";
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
  const rows = db
    .select()
    .from(mailboxAliases)
    .where(eq(mailboxAliases.mailboxId, id))
    .orderBy(desc(mailboxAliases.createdAt))
    .all();

  return apiOk({
    items: rows.map((r) => ({
      ...r,
      address: `${r.localPart}@${mbx.domain.hostname}`,
    })),
  });
}

const CreateAliasSchema = z.object({
  localPart: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9._-]+$/i)
    .optional(),
  label: z.string().max(80).optional().default(""),
  isMasked: z.boolean().optional().default(false),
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
    body = {};
  }

  const parsed = CreateAliasSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", "Invalid alias input");
  }

  const isMasked = parsed.data.isMasked || !parsed.data.localPart;
  const localPart = parsed.data.localPart
    ? parsed.data.localPart.toLowerCase().trim()
    : `m-${crypto.randomBytes(4).toString("hex")}`;

  const db = getDb();
  const existing = db
    .select()
    .from(mailboxAliases)
    .where(and(eq(mailboxAliases.domainId, mbx.domain.id), eq(mailboxAliases.localPart, localPart)))
    .get();
  if (existing) {
    return apiError(409, "CONFLICT", `${localPart}@${mbx.domain.hostname} already exists`);
  }

  const row = {
    id: newId("ali"),
    mailboxId: mbx.mailbox.id,
    domainId: mbx.domain.id,
    localPart,
    label: parsed.data.label.trim(),
    isMasked,
    enabled: true,
    createdAt: Date.now(),
  };

  db.insert(mailboxAliases).values(row).run();

  return apiOk(
    {
      alias: {
        ...row,
        address: `${localPart}@${mbx.domain.hostname}`,
      },
    },
    201,
  );
}

const ToggleAliasSchema = z.object({
  aliasId: z.string().min(1),
  enabled: z.boolean(),
});

export async function PATCH(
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

  const parsed = ToggleAliasSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", "aliasId and enabled are required");
  }

  const db = getDb();
  const res = db
    .update(mailboxAliases)
    .set({ enabled: parsed.data.enabled })
    .where(and(eq(mailboxAliases.id, parsed.data.aliasId), eq(mailboxAliases.mailboxId, id)))
    .run();

  if (res.changes === 0) return apiError(404, "NOT_FOUND", "Alias not found");
  return apiOk({ ok: true });
}
