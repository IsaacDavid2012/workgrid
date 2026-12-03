import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/index";
import { contacts } from "@/db/schema";
import { apiError, apiOk } from "@/lib/http";
import { newId } from "@/lib/id";
import { authenticateRequest } from "@/modules/auth/guard";
import {
  listContactsForUser,
  serializeVcard,
  setContactBlocked,
} from "@/modules/contacts/service";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "contacts:read" });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const q = url.searchParams.get("q") || undefined;
  const format = url.searchParams.get("format");

  const items = listContactsForUser(auth.ctx.user.id, q);
  if (format === "vcf") {
    const vcf = serializeVcard(items);
    return new NextResponse(vcf, {
      status: 200,
      headers: {
        "Content-Type": "text/vcard; charset=utf-8",
        "Content-Disposition": 'attachment; filename="workgrid-contacts.vcf"',
      },
    });
  }

  return apiOk({ items });
}

const CreateSchema = z.object({
  email: z.string().email().max(254),
  name: z.string().max(120).optional().default(""),
  company: z.string().max(120).optional().default(""),
  phone: z.string().max(40).optional().default(""),
  notes: z.string().max(2000).optional().default(""),
});

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "contacts:write" });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }
  const parsed = CreateSchema.safeParse(body);
  if (!parsed.success) return apiError(400, "VALIDATION_ERROR", "Valid email is required");

  const db = getDb();
  const email = parsed.data.email.toLowerCase().trim();
  const existing = db
    .select()
    .from(contacts)
    .where(and(eq(contacts.userId, auth.ctx.user.id), eq(contacts.email, email)))
    .get();
  if (existing) return apiError(409, "CONFLICT", "Contact already exists");

  const now = Date.now();
  const row = {
    id: newId("cnt"),
    userId: auth.ctx.user.id,
    email,
    name: parsed.data.name.trim(),
    company: parsed.data.company.trim(),
    phone: parsed.data.phone.trim(),
    notes: parsed.data.notes.trim(),
    isBlocked: false,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(contacts).values(row).run();
  return apiOk({ contact: row }, 201);
}

const PatchSchema = z.object({
  id: z.string().min(1),
  name: z.string().max(120).optional(),
  company: z.string().max(120).optional(),
  phone: z.string().max(40).optional(),
  notes: z.string().max(2000).optional(),
  isBlocked: z.boolean().optional(),
});

export async function PATCH(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "contacts:write" });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }
  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) return apiError(400, "VALIDATION_ERROR", "Invalid contact update");

  if (parsed.data.isBlocked !== undefined) {
    const ok = setContactBlocked(auth.ctx.user.id, parsed.data.id, parsed.data.isBlocked);
    if (!ok) return apiError(404, "NOT_FOUND", "Contact not found");
  }

  const updates: Partial<typeof contacts.$inferInsert> = { updatedAt: Date.now() };
  if (parsed.data.name !== undefined) updates.name = parsed.data.name.trim();
  if (parsed.data.company !== undefined) updates.company = parsed.data.company.trim();
  if (parsed.data.phone !== undefined) updates.phone = parsed.data.phone.trim();
  if (parsed.data.notes !== undefined) updates.notes = parsed.data.notes.trim();

  const db = getDb();
  const res = db
    .update(contacts)
    .set(updates)
    .where(and(eq(contacts.id, parsed.data.id), eq(contacts.userId, auth.ctx.user.id)))
    .run();
  if (res.changes === 0) return apiError(404, "NOT_FOUND", "Contact not found");
  return apiOk({ ok: true });
}

export async function DELETE(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "contacts:write" });
  if (!auth.ok) return auth.response;

  const id = new URL(req.url).searchParams.get("id");
  if (!id) return apiError(400, "VALIDATION_ERROR", "id query param is required");

  const db = getDb();
  const res = db
    .delete(contacts)
    .where(and(eq(contacts.id, id), eq(contacts.userId, auth.ctx.user.id)))
    .run();
  if (res.changes === 0) return apiError(404, "NOT_FOUND", "Contact not found");
  return apiOk({ deleted: true });
}
