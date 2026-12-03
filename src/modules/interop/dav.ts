import type { IncomingMessage, ServerResponse } from "node:http";
import { and, eq } from "drizzle-orm";
import { getDb } from "../../db/index";
import { calendarEvents, contacts, type UserRow } from "../../db/schema";
import { rateLimiter } from "../../lib/rate-limit";
import { findApiKeyByBearer, type ApiScope } from "../auth/api-keys";
import { importIcsForUser, serializeEventsToIcs } from "../calendar/ics";
import { importContactsForUser, parseVcard, serializeVcard } from "../contacts/service";

interface DavAuthResult {
  user: UserRow;
  scopes: ApiScope[];
}

/**
 * Authenticates CalDAV / CardDAV requests using HTTP Basic Auth (`email:wg_api_key`)
 * or Bearer API key (`Authorization: Bearer wg_...`).
 */
export function authenticateDavHeader(
  authHeader: string | undefined,
  requiredScope: ApiScope,
): DavAuthResult | null {
  if (!authHeader) return null;
  let token = "";

  if (authHeader.toLowerCase().startsWith("bearer ")) {
    token = authHeader.slice(7).trim();
  } else if (authHeader.toLowerCase().startsWith("basic ")) {
    const decoded = Buffer.from(authHeader.slice(6).trim(), "base64").toString("utf8");
    const sep = decoded.indexOf(":");
    if (sep === -1) return null;
    token = decoded.slice(sep + 1).trim();
  } else {
    return null;
  }

  const resolved = findApiKeyByBearer(token);
  if (!resolved) return null;
  if (!resolved.scopes.includes(requiredScope)) return null;
  return { user: resolved.user, scopes: resolved.scopes };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export async function handleDavRequest(params: {
  method: string;
  pathname: string;
  authHeader: string | undefined;
  bodyText: string;
}): Promise<{ status: number; headers: Record<string, string>; body: string }> {
  const method = params.method.toUpperCase();
  const isCaldav = params.pathname.startsWith("/api/dav/caldav");
  const isCarddav = params.pathname.startsWith("/api/dav/carddav");

  if (!isCaldav && !isCarddav) {
    return { status: 404, headers: { "Content-Type": "text/plain" }, body: "Not Found" };
  }

  if (method === "OPTIONS") {
    return {
      status: 204,
      headers: {
        Allow: "OPTIONS, GET, PUT, DELETE, PROPFIND, REPORT",
        DAV: isCaldav ? "1, 2, calendar-access" : "1, 2, addressbook",
      },
      body: "",
    };
  }

  const isWrite = method === "PUT" || method === "DELETE";
  const requiredScope: ApiScope = isCaldav
    ? isWrite
      ? "calendar:write"
      : "calendar:read"
    : isWrite
      ? "contacts:write"
      : "contacts:read";

  const auth = authenticateDavHeader(params.authHeader, requiredScope);
  if (!auth) {
    return {
      status: 401,
      headers: {
        "WWW-Authenticate": 'Basic realm="WorkGrid DAV (use email + wg_ API key)"',
        "Content-Type": "text/plain",
      },
      body: "Unauthorized",
    };
  }

  const db = getDb();

  // ========================
  // CalDAV
  // ========================
  if (isCaldav) {
    const suffix = params.pathname.replace(/^\/api\/dav\/caldav\/?/, "").replace(/\.ics$/i, "");

    if (method === "PROPFIND" || method === "REPORT") {
      const evs = db
        .select()
        .from(calendarEvents)
        .where(eq(calendarEvents.userId, auth.user.id))
        .all();

      const responses = evs
        .map((ev) => {
          const ics = serializeEventsToIcs([ev], { method: "PUBLISH" });
          return `<D:response>
  <D:href>/api/dav/caldav/${encodeURIComponent(ev.icalUid)}.ics</D:href>
  <D:propstat>
    <D:prop>
      <D:getetag>"${ev.updatedAt}"</D:getetag>
      <D:getcontenttype>text/calendar; charset=utf-8</D:getcontenttype>
      <C:calendar-data>${escapeXml(ics)}</C:calendar-data>
    </D:prop>
    <D:status>HTTP/1.1 200 OK</D:status>
  </D:propstat>
</D:response>`;
        })
        .join("\n");

      const xml = `<?xml version="1.0" encoding="utf-8"?>
<D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
<D:response>
  <D:href>/api/dav/caldav/</D:href>
  <D:propstat>
    <D:prop>
      <D:resourcetype><D:collection/><C:calendar/></D:resourcetype>
      <D:displayname>WorkGrid Calendar</D:displayname>
    </D:prop>
    <D:status>HTTP/1.1 200 OK</D:status>
  </D:propstat>
</D:response>
${responses}
</D:multistatus>`;

      return {
        status: 207,
        headers: { "Content-Type": "application/xml; charset=utf-8" },
        body: xml,
      };
    }

    if (method === "GET") {
      if (!suffix) {
        const all = db
          .select()
          .from(calendarEvents)
          .where(eq(calendarEvents.userId, auth.user.id))
          .all();
        return {
          status: 200,
          headers: { "Content-Type": "text/calendar; charset=utf-8" },
          body: serializeEventsToIcs(all, { method: "PUBLISH" }),
        };
      }
      const uid = decodeURIComponent(suffix);
      const ev = db
        .select()
        .from(calendarEvents)
        .where(and(eq(calendarEvents.userId, auth.user.id), eq(calendarEvents.icalUid, uid)))
        .get();
      if (!ev) return { status: 404, headers: {}, body: "Not Found" };
      return {
        status: 200,
        headers: {
          "Content-Type": "text/calendar; charset=utf-8",
          ETag: `"${ev.updatedAt}"`,
        },
        body: serializeEventsToIcs([ev], { method: "PUBLISH" }),
      };
    }

    if (method === "PUT") {
      if (!params.bodyText.includes("BEGIN:VCALENDAR")) {
        return { status: 400, headers: {}, body: "Invalid iCalendar payload" };
      }
      importIcsForUser(auth.user.id, params.bodyText, "import");
      return { status: 201, headers: {}, body: "" };
    }

    if (method === "DELETE" && suffix) {
      const uid = decodeURIComponent(suffix);
      const res = db
        .delete(calendarEvents)
        .where(and(eq(calendarEvents.userId, auth.user.id), eq(calendarEvents.icalUid, uid)))
        .run();
      return { status: res.changes > 0 ? 204 : 404, headers: {}, body: "" };
    }
  }

  // ========================
  // CardDAV
  // ========================
  if (isCarddav) {
    const suffix = params.pathname.replace(/^\/api\/dav\/carddav\/?/, "").replace(/\.vcf$/i, "");

    if (method === "PROPFIND" || method === "REPORT") {
      const rows = db
        .select()
        .from(contacts)
        .where(eq(contacts.userId, auth.user.id))
        .all();

      const responses = rows
        .map((c) => {
          const vcf = serializeVcard([c]);
          return `<D:response>
  <D:href>/api/dav/carddav/${encodeURIComponent(c.id)}.vcf</D:href>
  <D:propstat>
    <D:prop>
      <D:getetag>"${c.updatedAt}"</D:getetag>
      <D:getcontenttype>text/vcard; charset=utf-8</D:getcontenttype>
      <CR:address-data>${escapeXml(vcf)}</CR:address-data>
    </D:prop>
    <D:status>HTTP/1.1 200 OK</D:status>
  </D:propstat>
</D:response>`;
        })
        .join("\n");

      const xml = `<?xml version="1.0" encoding="utf-8"?>
<D:multistatus xmlns:D="DAV:" xmlns:CR="urn:ietf:params:xml:ns:carddav">
<D:response>
  <D:href>/api/dav/carddav/</D:href>
  <D:propstat>
    <D:prop>
      <D:resourcetype><D:collection/><CR:addressbook/></D:resourcetype>
      <D:displayname>WorkGrid Contacts</D:displayname>
    </D:prop>
    <D:status>HTTP/1.1 200 OK</D:status>
  </D:propstat>
</D:response>
${responses}
</D:multistatus>`;

      return {
        status: 207,
        headers: { "Content-Type": "application/xml; charset=utf-8" },
        body: xml,
      };
    }

    if (method === "GET") {
      if (!suffix) {
        const all = db.select().from(contacts).where(eq(contacts.userId, auth.user.id)).all();
        return {
          status: 200,
          headers: { "Content-Type": "text/vcard; charset=utf-8" },
          body: serializeVcard(all),
        };
      }
      const id = decodeURIComponent(suffix);
      const row = db
        .select()
        .from(contacts)
        .where(and(eq(contacts.userId, auth.user.id), eq(contacts.id, id)))
        .get();
      if (!row) return { status: 404, headers: {}, body: "Not Found" };
      return {
        status: 200,
        headers: { "Content-Type": "text/vcard; charset=utf-8", ETag: `"${row.updatedAt}"` },
        body: serializeVcard([row]),
      };
    }

    if (method === "PUT") {
      const parsed = parseVcard(params.bodyText);
      if (parsed.length === 0) return { status: 400, headers: {}, body: "Invalid vCard" };
      importContactsForUser(auth.user.id, parsed);
      return { status: 201, headers: {}, body: "" };
    }

    if (method === "DELETE" && suffix) {
      const id = decodeURIComponent(suffix);
      const res = db
        .delete(contacts)
        .where(and(eq(contacts.userId, auth.user.id), eq(contacts.id, id)))
        .run();
      return { status: res.changes > 0 ? 204 : 404, headers: {}, body: "" };
    }
  }

  return { status: 405, headers: {}, body: "Method Not Allowed" };
}

/**
 * Node HTTP handler mounted directly in src/server.ts so non-standard WebDAV verbs
 * (PROPFIND, REPORT) bypass Next.js router method restrictions cleanly.
 */
const MAX_DAV_BODY_BYTES = 5 * 1024 * 1024;

export function handleNodeDavHttp(req: IncomingMessage, res: ServerResponse): void {
  const remoteIp =
    (typeof req.headers["x-workgrid-remote-ip"] === "string"
      ? req.headers["x-workgrid-remote-ip"]
      : req.socket.remoteAddress?.replace(/^::ffff:/, "")) || "127.0.0.1";
  const rl = rateLimiter.check(`dav:${remoteIp}`, 300, 60_000);
  if (!rl.allowed) {
    res.statusCode = 429;
    res.setHeader("Retry-After", String(rl.retryAfterSec));
    res.end("Too Many Requests");
    return;
  }

  const pathname = (req.url || "").split("?")[0] || "";
  const chunks: Buffer[] = [];
  let total = 0;
  let aborted = false;

  req.on("error", () => {
    aborted = true;
    if (!res.headersSent) {
      res.statusCode = 400;
      res.end("Bad Request");
    }
  });

  req.on("data", (chunk: Buffer) => {
    if (aborted) return;
    total += chunk.length;
    if (total > MAX_DAV_BODY_BYTES) {
      aborted = true;
      res.statusCode = 413;
      res.end("Payload Too Large");
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });

  req.on("end", () => {
    if (aborted) return;
    const bodyText = Buffer.concat(chunks).toString("utf8");
    handleDavRequest({
      method: req.method || "GET",
      pathname,
      authHeader: typeof req.headers.authorization === "string" ? req.headers.authorization : undefined,
      bodyText,
    })
      .then((result) => {
        res.statusCode = result.status;
        for (const [k, v] of Object.entries(result.headers)) {
          res.setHeader(k, v);
        }
        res.end(result.body);
      })
      .catch((err) => {
        console.error("[dav] Error:", err);
        res.statusCode = 500;
        res.end("Internal DAV Error");
      });
  });
}
