import { desc } from "drizzle-orm";
import { getDb } from "@/db/index";
import { auditLogs } from "@/db/schema";
import { apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { requireAdmin: true });
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 50)));

  const db = getDb();
  const rows = db
    .select()
    .from(auditLogs)
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit)
    .all();

  return apiOk({
    items: rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      actorType: r.actorType,
      action: r.action,
      targetType: r.targetType,
      targetId: r.targetId,
      ip: r.ip,
      metadata: JSON.parse(r.metadataJson),
      createdAt: r.createdAt,
    })),
  });
}
