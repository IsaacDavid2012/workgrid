import crypto from "node:crypto";
import PostalMime from "postal-mime";
import { and, eq } from "drizzle-orm";
import { getDb } from "../../db/index";
import { contacts, mailboxMembers, messageAttachments, messages } from "../../db/schema";
import { getConfig } from "../../lib/config";
import { timingSafeEqualStr } from "../../lib/crypto";
import { newId } from "../../lib/id";
import { blobStorage } from "../../lib/storage";
import { getEffectiveIntegrationConfig } from "../integrations/service";
import { enqueueJob } from "../jobs/queue";
import { registerJobHandler } from "../jobs/worker";
import { wsHub } from "../ws/hub";
import { getOrCreateNotificationPrefs, notifyUser } from "../notifications/service";
import { resolveInboundRouting, splitEmailAddress } from "./routing";
import { evaluateSpamAndAuth } from "./spam";
import { cleanMessageId, parseReferences, resolveThreadId } from "./threading";

const REPLAY_WINDOW_MS = 5 * 60 * 1000;
const MAX_ATTACHMENTS = 20;
const MAX_TOTAL_DECODED_ATT_BYTES = 35 * 1024 * 1024;

export function computeInboundHmac(
  secret: string,
  timestamp: string,
  fromAddr: string,
  toAddr: string,
  rawBody: Buffer,
): string {
  const prefix = Buffer.from(`v1\n${timestamp}\n${fromAddr}\n${toAddr}\n`, "utf8");
  return crypto.createHmac("sha256", secret).update(prefix).update(rawBody).digest("hex");
}

export function verifyInboundHmac(params: {
  timestamp: string;
  fromAddr: string;
  toAddr: string;
  signature: string;
  rawBody: Buffer;
}): { ok: boolean; reason?: string } {
  const secret = getEffectiveIntegrationConfig().inboundWebhookSecret;
  if (!secret) {
    return { ok: false, reason: "INBOUND_WEBHOOK_SECRET is not configured" };
  }

  const tsNum = Number(params.timestamp);
  if (!Number.isFinite(tsNum) || tsNum <= 0) {
    return { ok: false, reason: "Invalid timestamp header" };
  }

  // Support both unix seconds and unix milliseconds
  const tsMs = tsNum < 1e12 ? tsNum * 1000 : tsNum;
  if (Math.abs(Date.now() - tsMs) > REPLAY_WINDOW_MS) {
    return { ok: false, reason: "Request timestamp outside 5-minute replay window" };
  }

  const expected = computeInboundHmac(
    secret,
    params.timestamp,
    params.fromAddr,
    params.toAddr,
    params.rawBody,
  );
  const provided = params.signature.replace(/^sha256=/i, "").trim().toLowerCase();
  if (!timingSafeEqualStr(expected, provided)) {
    return { ok: false, reason: "Invalid HMAC signature" };
  }

  return { ok: true };
}

export interface AcceptInboundResult {
  decision: "store" | "forward" | "reject";
  reason?: string;
  forwardTo?: string;
  jobId?: string;
  rawBlobKey?: string;
}

/**
 * Evaluates envelope routing immediately, persists raw .eml to disk,
 * and enqueues `mail.parse_inbound` for crash-safe async processing.
 */
export async function acceptInboundEmail(params: {
  fromAddr: string;
  toAddr: string;
  rawBody: Buffer;
  fromTrustedRelay: boolean;
}): Promise<AcceptInboundResult> {
  const { maxInboundBytes } = getConfig().mail;
  if (params.rawBody.length > maxInboundBytes) {
    return { decision: "reject", reason: "Message exceeds maximum allowed size" };
  }

  const routing = resolveInboundRouting({
    fromAddr: params.fromAddr,
    toAddr: params.toAddr,
  });

  if (routing.action === "reject") {
    return { decision: "reject", reason: routing.reason };
  }

  if (routing.action === "forward") {
    return { decision: "forward", forwardTo: routing.forwardTo };
  }

  // Store raw .eml immediately
  const now = new Date();
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const msgId = newId("msg");
  const rawBlobKey = `raw-mail/${yyyy}/${mm}/${msgId}.eml`;
  await blobStorage.put(rawBlobKey, params.rawBody);

  const job = enqueueJob("mail.parse_inbound", {
    msgId,
    rawBlobKey,
    fromAddr: params.fromAddr,
    toAddr: params.toAddr,
    fromTrustedRelay: params.fromTrustedRelay,
  });

  return {
    decision: routing.forwardTo ? "forward" : "store",
    forwardTo: routing.forwardTo ?? undefined,
    jobId: job.id,
    rawBlobKey,
  };
}

export interface ParseInboundPayload {
  msgId: string;
  rawBlobKey: string;
  fromAddr: string;
  toAddr: string;
  fromTrustedRelay?: boolean;
}

export async function processInboundMessage(payload: ParseInboundPayload): Promise<string | null> {
  const rawEmail = await blobStorage.get(payload.rawBlobKey);
  if (!rawEmail) {
    throw new Error(`Raw email blob missing: ${payload.rawBlobKey}`);
  }

  const parser = new PostalMime();
  const parsed = await parser.parse(rawEmail);

  const subject = (parsed.subject || "(no subject)").slice(0, 500);
  const fromHeader = parsed.from?.address
    ? parsed.from.name
      ? `${parsed.from.name} <${parsed.from.address}>`
      : parsed.from.address
    : payload.fromAddr;
  const toHeader =
    parsed.to?.map((t) => (t.name ? `${t.name} <${t.address}>` : t.address)).join(", ") ||
    payload.toAddr;
  const ccHeader =
    parsed.cc?.map((t) => (t.name ? `${t.name} <${t.address}>` : t.address)).join(", ") || "";
  const replyToHeader =
    parsed.replyTo?.map((t) => t.address).filter(Boolean).join(", ") || "";

  const headerMap: Record<string, string> = {};
  for (const h of parsed.headers ?? []) {
    headerMap[h.key.toLowerCase()] = h.value;
  }

  // Re-evaluate full routing with parsed subject & headers
  const routing = resolveInboundRouting({
    fromAddr: parsed.from?.address || payload.fromAddr,
    toAddr: payload.toAddr,
    subject,
    headers: headerMap,
  });

  if (routing.action !== "store") {
    return null;
  }

  const textBody = (parsed.text || "").slice(0, 500_000);
  const htmlBody = (parsed.html || "").slice(0, 1_000_000);
  const snippetSource = textBody || htmlBody.replace(/<[^>]+>/g, " ");
  const snippet = snippetSource.replace(/\s+/g, " ").trim().slice(0, 180);

  const inReplyTo = cleanMessageId(parsed.inReplyTo);
  const references = parseReferences(parsed.references);
  const providerMessageId = cleanMessageId(parsed.messageId);

  const threadId = resolveThreadId({
    mailboxId: routing.mailbox.id,
    inReplyTo,
    references,
    subject,
  });

  const spamEval = await evaluateSpamAndAuth({
    rawEmail,
    fromAddr: parsed.from?.address || payload.fromAddr,
    subject,
    textBody,
    htmlBody,
    authResultsHeader: headerMap["authentication-results"],
    fromTrustedRelay: payload.fromTrustedRelay,
  });

  const finalStatus =
    routing.statusOverride ?? (spamEval.verdict === "spam" ? "spam" : "received");

  const db = getDb();
  const createdAt = Date.now();
  const msgId = payload.msgId || newId("msg");

  db.insert(messages)
    .values({
      id: msgId,
      mailboxId: routing.mailbox.id,
      direction: "inbound",
      status: finalStatus,
      folderId: routing.folderId ?? null,
      threadId,
      providerMessageId,
      inReplyTo,
      referencesJson: JSON.stringify(references),
      fromAddr: fromHeader,
      toAddr: toHeader,
      ccAddr: ccHeader,
      bccAddr: "",
      replyTo: replyToHeader,
      subject,
      snippet,
      textBody,
      htmlBody,
      rawBlobKey: payload.rawBlobKey,
      isRead: false,
      isStarred: false,
      snoozedUntil: null,
      spamScore: spamEval.score,
      spamVerdict: spamEval.verdict,
      spamSignalsJson: JSON.stringify(spamEval.signals),
      scheduledAt: null,
      trashedAt: finalStatus === "trash" ? createdAt : null,
      createdAt,
    })
    .run();

  // Persist bounded attachments (max 20, max total decoded bytes)
  const rawAttachments = (parsed.attachments ?? []).slice(0, MAX_ATTACHMENTS);
  let totalAttBytes = 0;
  for (const att of rawAttachments) {
    const buf =
      typeof att.content === "string"
        ? Buffer.from(att.content, "utf8")
        : att.content instanceof ArrayBuffer
          ? Buffer.from(new Uint8Array(att.content))
          : Buffer.from(att.content);
    if (totalAttBytes + buf.length > MAX_TOTAL_DECODED_ATT_BYTES) break;
    totalAttBytes += buf.length;

    const attId = newId("att");
    const blobKey = `attachments/${attId}`;
    await blobStorage.put(blobKey, buf);

    db.insert(messageAttachments)
      .values({
        id: attId,
        messageId: msgId,
        filename: (att.filename || "attachment.bin").slice(0, 255),
        contentType: (att.mimeType || "application/octet-stream").slice(0, 128),
        sizeBytes: buf.length,
        contentId: att.contentId ? att.contentId.replace(/^<|>$/g, "") : null,
        disposition: att.disposition === "inline" ? "inline" : "attachment",
        blobKey,
      })
      .run();
  }

  // Auto-harvest sender into contacts for mailbox owner
  const senderEmail = splitEmailAddress(parsed.from?.address || payload.fromAddr);
  if (senderEmail) {
    const emailStr = `${senderEmail.localPart}@${senderEmail.hostname}`;
    const existingContact = db
      .select()
      .from(contacts)
      .where(and(eq(contacts.userId, routing.mailbox.ownerUserId), eq(contacts.email, emailStr)))
      .get();

    if (!existingContact) {
      db.insert(contacts)
        .values({
          id: newId("cnt"),
          userId: routing.mailbox.ownerUserId,
          email: emailStr,
          name: (parsed.from?.name || "").slice(0, 120),
          company: "",
          phone: "",
          notes: "",
          isBlocked: false,
          createdAt,
          updatedAt: createdAt,
        })
        .onConflictDoNothing()
        .run();
    }
  }

  // Emit real-time WebSocket push to mailbox owner & members
  const memberRows = db
    .select({ userId: mailboxMembers.userId })
    .from(mailboxMembers)
    .where(eq(mailboxMembers.mailboxId, routing.mailbox.id))
    .all();

  const notifyUsers = new Set<string>([
    routing.mailbox.ownerUserId,
    ...memberRows.map((m) => m.userId),
  ]);

  for (const uid of notifyUsers) {
    wsHub.sendToUser(uid, {
      type: "mail.received",
      payload: {
        messageId: msgId,
        mailboxId: routing.mailbox.id,
        threadId,
        fromAddr: fromHeader,
        subject,
        status: finalStatus,
      },
    });

    if (finalStatus === "received") {
      const prefs = getOrCreateNotificationPrefs(uid);
      if (prefs.newMailPush) {
        await notifyUser({
          userId: uid,
          type: "mail_received",
          title: fromHeader,
          body: subject,
          linkUrl: `/mail`,
          dedupeKey: `mail:${msgId}:${uid}`,
        });
      }
    }
  }

  return msgId;
}

// Register worker job handler
export function registerInboundMailJob(): void {
  registerJobHandler("mail.parse_inbound", async (payload) => {
    await processInboundMessage(payload as unknown as ParseInboundPayload);
  });
}
