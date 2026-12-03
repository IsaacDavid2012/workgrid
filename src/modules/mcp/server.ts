import { getDb } from "../../db/index";
import { calendarEvents, notes } from "../../db/schema";
import { getConfig } from "../../lib/config";
import { newId } from "../../lib/id";
import type { ApiScope } from "../auth/api-keys";
import type { AuthContext } from "../auth/guard";
import { listExpandedEventsForUser } from "../calendar/recurrence";
import { listContactsForUser } from "../contacts/service";
import { listUserMailboxes } from "../mail/access";
import { searchMailboxMessages } from "../mail/search";
import { searchNotesForUser } from "../notes/service";
import { searchRssItemsForUser } from "../rss/service";

interface McpToolDef {
  name: string;
  description: string;
  requiredScope?: ApiScope;
  inputSchema: Record<string, unknown>;
}

const MCP_TOOLS: McpToolDef[] = [
  {
    name: "search_workspace",
    description: "Full-text search across WorkGrid Notes, RSS articles, and Mail.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "Search query" } },
      required: ["query"],
    },
  },
  {
    name: "list_messages",
    description: "List or search emails in the user's primary mailbox.",
    requiredScope: "mail:read",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "list_calendar_events",
    description: "List expanded calendar events in a UTC epoch ms range.",
    requiredScope: "calendar:read",
    inputSchema: {
      type: "object",
      properties: {
        startMs: { type: "number" },
        endMs: { type: "number" },
      },
    },
  },
  {
    name: "create_calendar_event",
    description: "Create a new calendar event.",
    requiredScope: "calendar:write",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        startsAt: { type: "number" },
        endsAt: { type: "number" },
        location: { type: "string" },
      },
      required: ["title", "startsAt", "endsAt"],
    },
  },
  {
    name: "list_notes",
    description: "List or search Markdown notes.",
    requiredScope: "notes:read",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" }, limit: { type: "number" } },
    },
  },
  {
    name: "create_note",
    description: "Create a new Markdown note.",
    requiredScope: "notes:write",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        contentMd: { type: "string" },
      },
      required: ["title", "contentMd"],
    },
  },
  {
    name: "list_rss_items",
    description: "List or search RSS articles.",
    requiredScope: "rss:read",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        unreadOnly: { type: "boolean" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "list_contacts",
    description: "List or search contacts.",
    requiredScope: "contacts:read",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" } },
    },
  },
];

function hasScope(ctx: AuthContext, scope?: ApiScope): boolean {
  if (!scope) return true;
  if (ctx.scopes === "*") return true;
  return ctx.scopes.includes(scope);
}

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export function handleMcpJsonRpc(ctx: AuthContext, req: JsonRpcRequest) {
  const id = req.id ?? null;

  if (req.method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "workgrid-mcp", version: "1.0.0" },
      },
    };
  }

  if (req.method === "tools/list") {
    const visible = MCP_TOOLS.filter((t) => hasScope(ctx, t.requiredScope)).map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
    }));
    return { jsonrpc: "2.0", id, result: { tools: visible } };
  }

  if (req.method === "tools/call") {
    const toolName = String(req.params?.name || "");
    const args = (req.params?.arguments ?? {}) as Record<string, unknown>;
    const def = MCP_TOOLS.find((t) => t.name === toolName);
    if (!def) {
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Unknown tool: ${toolName}` },
      };
    }
    if (!hasScope(ctx, def.requiredScope)) {
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32003, message: `Missing required scope: ${def.requiredScope}` },
      };
    }

    const resultData = executeMcpTool(ctx, toolName, args);
    return {
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text: JSON.stringify(resultData, null, 2) }],
      },
    };
  }

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${req.method}` },
  };
}

function executeMcpTool(
  ctx: AuthContext,
  name: string,
  args: Record<string, unknown>,
): unknown {
  const now = Date.now();
  switch (name) {
    case "search_workspace": {
      const q = String(args.query || "").trim();
      return {
        notes: hasScope(ctx, "notes:read")
          ? searchNotesForUser({ userId: ctx.user.id, query: q, limit: 5 })
          : [],
        rss: hasScope(ctx, "rss:read")
          ? searchRssItemsForUser({ userId: ctx.user.id, query: q, limit: 5 }).items
          : [],
        mail: hasScope(ctx, "mail:read")
          ? listUserMailboxes(ctx)
              .slice(0, 1)
              .flatMap((m) =>
                searchMailboxMessages({ mailboxId: m.mailbox.id, query: q, limit: 5 }).items,
              )
          : [],
      };
    }
    case "list_messages": {
      const mbx = listUserMailboxes(ctx)[0];
      if (!mbx) return { items: [] };
      return searchMailboxMessages({
        mailboxId: mbx.mailbox.id,
        query: args.query ? String(args.query) : undefined,
        limit: Number(args.limit || 20),
      });
    }
    case "list_calendar_events": {
      const startMs = Number(args.startMs || now);
      const endMs = Number(args.endMs || now + 7 * 24 * 60 * 60 * 1000);
      return { items: listExpandedEventsForUser(ctx.user.id, startMs, endMs) };
    }
    case "create_calendar_event": {
      const db = getDb();
      const id = newId("evt");
      const row = {
        id,
        userId: ctx.user.id,
        icalUid: `${id}@${getConfig().rpId || "workgrid.local"}`,
        title: String(args.title || "Untitled").slice(0, 200),
        description: "",
        location: String(args.location || "").slice(0, 500),
        color: "#2563eb",
        startsAt: Number(args.startsAt),
        endsAt: Number(args.endsAt),
        allDay: false,
        timeZone: ctx.user.timeZone || "UTC",
        rrule: null,
        exdatesJson: "[]",
        attendeesJson: "[]",
        reminderOffsetsJson: "[120,30,5]",
        sequence: 0,
        source: "local" as const,
        createdAt: now,
        updatedAt: now,
      };
      db.insert(calendarEvents).values(row).run();
      return { event: row };
    }
    case "list_notes": {
      return {
        items: searchNotesForUser({
          userId: ctx.user.id,
          query: args.query ? String(args.query) : undefined,
          limit: Number(args.limit || 20),
        }),
      };
    }
    case "create_note": {
      const db = getDb();
      const id = newId("nte");
      const row = {
        id,
        userId: ctx.user.id,
        folderId: null,
        title: String(args.title || "Untitled").slice(0, 200),
        contentMd: String(args.contentMd || "").slice(0, 500_000),
        isPinned: false,
        isArchived: false,
        isTrashed: false,
        sourceUrl: null,
        sourceRssItemId: null,
        shareToken: null,
        shareExpiresAt: null,
        createdAt: now,
        updatedAt: now,
      };
      db.insert(notes).values(row).run();
      return { note: row };
    }
    case "list_rss_items": {
      return searchRssItemsForUser({
        userId: ctx.user.id,
        query: args.query ? String(args.query) : undefined,
        unread: args.unreadOnly === true ? true : undefined,
        limit: Number(args.limit || 20),
      });
    }
    case "list_contacts": {
      return {
        items: listContactsForUser(
          ctx.user.id,
          args.query ? String(args.query) : undefined,
        ),
      };
    }
    default:
      return null;
  }
}
