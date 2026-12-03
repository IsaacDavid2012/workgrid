import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import { driveItems } from "@/db/schema";
import { getConfig } from "@/lib/config";
import { apiError, apiOk } from "@/lib/http";
import { rateLimiter } from "@/lib/rate-limit";
import { blobStorage } from "@/lib/storage";
import { writeAuditLog } from "@/modules/auth/audit";
import { authenticateRequest } from "@/modules/auth/guard";
import { readMountedFile } from "@/modules/files/mounted";
import { getAuthorizedMailbox } from "@/modules/mail/access";
import { cancelScheduledEmail, queueOutboundEmail, type OutboundAttachmentInput } from "@/modules/mail/outbound";

export const dynamic = "force-dynamic";

const AttachmentSchema = z.object({
  filename: z.string().min(1).max(255),
  contentType: z.string().min(1).max(128).optional().default("application/octet-stream"),
  contentBase64: z.string().min(1),
});

const SendSchema = z.object({
  mailboxId: z.string().min(1),
  from: z.string().email().optional(),
  to: z.union([z.string().email(), z.array(z.string().email()).min(1)]),
  cc: z.union([z.string().email(), z.array(z.string().email())]).optional(),
  bcc: z.union([z.string().email(), z.array(z.string().email())]).optional(),
  replyTo: z.string().email().optional(),
  subject: z.string().max(500).default(""),
  text: z.string().max(500_000).optional(),
  html: z.string().max(1_000_000).optional(),
  inReplyTo: z.string().optional(),
  references: z.array(z.string()).optional(),
  scheduledAt: z.number().int().optional(),
  undoDelaySec: z.number().int().min(0).max(30).optional().default(5),
  attachments: z.array(AttachmentSchema).max(20).optional(),
  driveItemIds: z.array(z.string().min(1)).max(20).optional(),
  mountedPaths: z.array(z.string().min(1)).max(20).optional(),
});

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "mail:send" });
  if (!auth.ok) return auth.response;

  const contentLength = Number(req.headers.get("content-length") || 0);
  if (contentLength > 40 * 1024 * 1024) {
    return apiError(413, "VALIDATION_ERROR", "Request payload exceeds 40 MiB limit");
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = SendSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid send payload");
  }

  const mbx = getAuthorizedMailbox(auth.ctx, parsed.data.mailboxId, true);
  if (!mbx) {
    return apiError(403, "FORBIDDEN", "No send access to this mailbox");
  }

  const hourlyCap = getConfig().mail.hourlySendCap;
  const rl = rateLimiter.check(`send:${mbx.mailbox.id}`, hourlyCap, 60 * 60 * 1000);
  if (!rl.allowed) {
    return apiError(429, "RATE_LIMITED", "Hourly mailbox send limit reached", undefined, {
      "Retry-After": String(rl.retryAfterSec),
    });
  }

  const toList = Array.isArray(parsed.data.to) ? parsed.data.to : [parsed.data.to];
  const ccList = parsed.data.cc
    ? Array.isArray(parsed.data.cc)
      ? parsed.data.cc
      : [parsed.data.cc]
    : [];
  const bccList = parsed.data.bcc
    ? Array.isArray(parsed.data.bcc)
      ? parsed.data.bcc
      : [parsed.data.bcc]
    : [];

  const fromAddr = parsed.data.from || mbx.address;

  const resolvedAttachments: OutboundAttachmentInput[] = [...(parsed.data.attachments ?? [])];

  // Zero-copy attach from managed Drive items
  if (parsed.data.driveItemIds?.length) {
    const db = getDb();
    for (const itemId of parsed.data.driveItemIds) {
      const item = db
        .select()
        .from(driveItems)
        .where(and(eq(driveItems.id, itemId), eq(driveItems.userId, auth.ctx.user.id)))
        .get();
      if (item && item.kind === "file" && item.blobKey) {
        const data = await blobStorage.get(item.blobKey);
        if (data) {
          resolvedAttachments.push({
            filename: item.name,
            contentType: item.contentType,
            contentBase64: data.toString("base64"),
          });
        }
      }
    }
  }

  // Zero-copy attach from MOUNTED_DIR (strict realpath containment)
  if (parsed.data.mountedPaths?.length) {
    for (const relPath of parsed.data.mountedPaths) {
      try {
        const mf = readMountedFile(relPath);
        resolvedAttachments.push({
          filename: mf.filename,
          contentType: "application/octet-stream",
          contentBase64: mf.buffer.toString("base64"),
        });
      } catch (err) {
        return apiError(
          403,
          "FORBIDDEN",
          err instanceof Error ? err.message : "Invalid mounted attachment path",
        );
      }
    }
  }

  const queued = await queueOutboundEmail({
    mailboxId: mbx.mailbox.id,
    from: fromAddr,
    to: toList,
    cc: ccList,
    bcc: bccList,
    replyTo: parsed.data.replyTo,
    subject: parsed.data.subject,
    text: parsed.data.text,
    html: parsed.data.html,
    inReplyTo: parsed.data.inReplyTo,
    references: parsed.data.references,
    scheduledAt: parsed.data.scheduledAt,
    undoDelaySec: parsed.data.undoDelaySec,
    attachments: resolvedAttachments,
  });

  writeAuditLog({
    userId: auth.ctx.user.id,
    actorType: auth.ctx.authType === "api_key" ? "api_key" : "user",
    action: "mail.queued_outbound",
    targetType: "message",
    targetId: queued.messageId,
    ip: auth.ctx.ip,
    metadata: { toCount: toList.length, scheduledAt: queued.scheduledAt },
  });

  return apiOk(queued, 202);
}

const CancelSchema = z.object({
  mailboxId: z.string().min(1),
  messageId: z.string().min(1),
});

export async function DELETE(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "mail:send" });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = CancelSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "VALIDATION_ERROR", "mailboxId and messageId are required");
  }

  const mbx = getAuthorizedMailbox(auth.ctx, parsed.data.mailboxId, true);
  if (!mbx) return apiError(403, "FORBIDDEN", "No write access to this mailbox");

  const cancelled = cancelScheduledEmail(parsed.data.mailboxId, parsed.data.messageId);
  if (!cancelled) {
    return apiError(409, "CONFLICT", "Message already sent or not scheduled");
  }

  return apiOk({ cancelled: true, status: "draft" });
}
