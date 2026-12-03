import { and, asc, desc, eq, inArray, like, or } from "drizzle-orm";
import { getDb } from "../../db/index";
import { contacts, mailboxes, messages, routingRules, type ContactRow } from "../../db/schema";
import { newId } from "../../lib/id";

export function listContactsForUser(userId: string, query?: string): ContactRow[] {
  const db = getDb();
  const rows = db
    .select()
    .from(contacts)
    .where(eq(contacts.userId, userId))
    .orderBy(asc(contacts.name), asc(contacts.email))
    .all();

  if (!query || !query.trim()) return rows;
  const q = query.trim().toLowerCase();
  return rows.filter(
    (c) =>
      c.email.toLowerCase().includes(q) ||
      c.name.toLowerCase().includes(q) ||
      c.company.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q),
  );
}

export function getRecentEmailsForContact(userId: string, contactEmail: string) {
  const db = getDb();
  const userMbxs = db
    .select({ id: mailboxes.id })
    .from(mailboxes)
    .where(eq(mailboxes.ownerUserId, userId))
    .all();
  if (userMbxs.length === 0) return [];

  const pattern = `%${contactEmail.toLowerCase()}%`;
  return db
    .select({
      id: messages.id,
      subject: messages.subject,
      fromAddr: messages.fromAddr,
      toAddr: messages.toAddr,
      direction: messages.direction,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .where(
      and(
        inArray(
          messages.mailboxId,
          userMbxs.map((m) => m.id),
        ),
        or(like(messages.fromAddr, pattern), like(messages.toAddr, pattern)),
      ),
    )
    .orderBy(desc(messages.createdAt))
    .limit(20)
    .all();
}

/**
 * Toggles `isBlocked` on a contact and automatically creates/removes
 * a mailbox-level `reject` routing rule for all of the user's mailboxes.
 */
export function setContactBlocked(userId: string, contactId: string, isBlocked: boolean): boolean {
  const db = getDb();
  const c = db
    .select()
    .from(contacts)
    .where(and(eq(contacts.id, contactId), eq(contacts.userId, userId)))
    .get();
  if (!c) return false;

  db.update(contacts)
    .set({ isBlocked, updatedAt: Date.now() })
    .where(eq(contacts.id, c.id))
    .run();

  const userMbxs = db
    .select({ id: mailboxes.id })
    .from(mailboxes)
    .where(eq(mailboxes.ownerUserId, userId))
    .all();

  const ruleName = `Blocked contact: ${c.email}`;
  for (const mbx of userMbxs) {
    if (isBlocked) {
      const existing = db
        .select()
        .from(routingRules)
        .where(
          and(
            eq(routingRules.mailboxId, mbx.id),
            eq(routingRules.matchField, "from"),
            eq(routingRules.matchValue, c.email),
            eq(routingRules.action, "reject"),
          ),
        )
        .get();
      if (!existing) {
        db.insert(routingRules)
          .values({
            id: newId("rul"),
            scope: "mailbox",
            domainId: null,
            mailboxId: mbx.id,
            name: ruleName,
            enabled: true,
            priority: 5,
            matchField: "from",
            matchOperator: "contains",
            matchValue: c.email,
            action: "reject",
            targetMailboxId: null,
            targetFolderId: null,
            forwardTo: null,
            keepCopy: false,
            rejectReason: "Sender blocked by recipient",
            matchCount: 0,
            lastMatchedAt: null,
          })
          .run();
      }
    } else {
      db.delete(routingRules)
        .where(
          and(
            eq(routingRules.mailboxId, mbx.id),
            eq(routingRules.matchField, "from"),
            eq(routingRules.matchValue, c.email),
            eq(routingRules.action, "reject"),
          ),
        )
        .run();
    }
  }

  return true;
}

export interface ImportedContact {
  email: string;
  name: string;
  company: string;
  phone: string;
  notes: string;
}

export function parseVcard(vcfText: string): ImportedContact[] {
  const unfolded = vcfText.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "");
  const cards = unfolded.split(/BEGIN:VCARD/i).slice(1);
  const out: ImportedContact[] = [];

  for (const card of cards) {
    const lines = card.split("\n");
    let email = "";
    let name = "";
    let company = "";
    let phone = "";
    let notes = "";

    for (const line of lines) {
      const idx = line.indexOf(":");
      if (idx === -1) continue;
      const key = line.slice(0, idx).split(";")[0]!.toUpperCase().trim();
      const val = line.slice(idx + 1).trim();
      if (key === "EMAIL" && !email) email = val.toLowerCase();
      else if (key === "FN" && !name) name = val;
      else if (key === "ORG" && !company) company = val.split(";")[0] || val;
      else if (key === "TEL" && !phone) phone = val;
      else if (key === "NOTE" && !notes) notes = val;
    }

    if (email && email.includes("@")) {
      out.push({ email, name, company, phone, notes });
    }
  }
  return out;
}

export function serializeVcard(rows: ContactRow[]): string {
  return rows
    .map((c) =>
      [
        "BEGIN:VCARD",
        "VERSION:3.0",
        `FN:${c.name || c.email}`,
        `EMAIL;TYPE=INTERNET:${c.email}`,
        ...(c.company ? [`ORG:${c.company}`] : []),
        ...(c.phone ? [`TEL:${c.phone}`] : []),
        ...(c.notes ? [`NOTE:${c.notes.replace(/\r?\n/g, "\\n")}`] : []),
        "END:VCARD",
      ].join("\r\n"),
    )
    .join("\r\n");
}

function parseCsvLine(line: string): string[] {
  const res: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      res.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  res.push(cur.trim());
  return res;
}

export function parseGoogleContactsCsv(csvText: string): ImportedContact[] {
  const lines = csvText.replace(/\r\n/g, "\n").split("\n").filter((l) => l.trim());
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]!).map((h) => h.toLowerCase());

  const idxName = headers.findIndex((h) => h === "name" || h === "first name");
  const idxLast = headers.findIndex((h) => h === "last name");
  const idxEmail = headers.findIndex((h) => h.includes("e-mail 1 - value") || h === "email");
  const idxOrg = headers.findIndex((h) => h.includes("organization 1 - name") || h === "company");
  const idxPhone = headers.findIndex((h) => h.includes("phone 1 - value") || h === "phone");
  const idxNotes = headers.findIndex((h) => h === "notes");

  if (idxEmail === -1) return [];

  const out: ImportedContact[] = [];
  for (const line of lines.slice(1)) {
    const cols = parseCsvLine(line);
    const email = (cols[idxEmail] || "").toLowerCase().trim();
    if (!email || !email.includes("@")) continue;
    const first = idxName >= 0 ? cols[idxName] || "" : "";
    const last = idxLast >= 0 ? cols[idxLast] || "" : "";
    const name = `${first} ${last}`.trim();
    out.push({
      email,
      name,
      company: idxOrg >= 0 ? cols[idxOrg] || "" : "",
      phone: idxPhone >= 0 ? cols[idxPhone] || "" : "",
      notes: idxNotes >= 0 ? cols[idxNotes] || "" : "",
    });
  }
  return out;
}

export function importContactsForUser(
  userId: string,
  list: ImportedContact[],
): { imported: number; updated: number } {
  const db = getDb();
  const now = Date.now();
  let imported = 0;
  let updated = 0;

  for (const c of list) {
    const existing = db
      .select()
      .from(contacts)
      .where(and(eq(contacts.userId, userId), eq(contacts.email, c.email)))
      .get();

    if (existing) {
      db.update(contacts)
        .set({
          name: c.name || existing.name,
          company: c.company || existing.company,
          phone: c.phone || existing.phone,
          notes: c.notes || existing.notes,
          updatedAt: now,
        })
        .where(eq(contacts.id, existing.id))
        .run();
      updated += 1;
    } else {
      db.insert(contacts)
        .values({
          id: newId("cnt"),
          userId,
          email: c.email,
          name: c.name.slice(0, 120),
          company: c.company.slice(0, 120),
          phone: c.phone.slice(0, 40),
          notes: c.notes.slice(0, 2000),
          isBlocked: false,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      imported += 1;
    }
  }
  return { imported, updated };
}
