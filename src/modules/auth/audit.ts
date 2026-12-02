import { getDb } from "../../db/index";
import { auditLogs } from "../../db/schema";
import { newId } from "../../lib/id";

export interface AuditInput {
  userId?: string | null;
  actorType: "user" | "api_key" | "system" | "anonymous";
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  ip: string;
  metadata?: Record<string, unknown>;
}

export function writeAuditLog(input: AuditInput): void {
  const db = getDb();
  db.insert(auditLogs)
    .values({
      id: newId("aud"),
      userId: input.userId ?? null,
      actorType: input.actorType,
      action: input.action,
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
      ip: input.ip,
      metadataJson: JSON.stringify(input.metadata ?? {}),
      createdAt: Date.now(),
    })
    .run();
}
