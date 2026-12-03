import crypto from "node:crypto";
import nodemailer from "nodemailer";
import { and, eq } from "drizzle-orm";
import { getDb } from "../../db/index";
import {
  backgroundJobs,
  domains,
  mailboxes,
  messageAttachments,
  messages,
} from "../../db/schema";
import { newId } from "../../lib/id";
import { blobStorage } from "../../lib/storage";
import { getEffectiveIntegrationConfig } from "../integrations/service";
import { enqueueJob } from "../jobs/queue";
import { registerJobHandler } from "../jobs/worker";
import { wsHub } from "../ws/hub";
import { cleanMessageId, resolveThreadId } from "./threading";

export interface OutboundAttachmentInput {
  filename: string;
  contentType: string;
  contentBase64: string;
}

export interface SendMailInput {
  mailboxId: string;
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  subject: string;
  text?: string;
  html?: string;
  inReplyTo?: string;
  references?: string[];
  scheduledAt?: number;
  undoDelaySec?: number;
  attachments?: OutboundAttachmentInput[];
}

export async function queueOutboundEmail(input: SendMailInput): Promise<{
  messageId: string;
  threadId: string;
  status: "scheduled" | "sent";
  scheduledAt: number;
  jobId: string;
}> {
  const db = getDb();
  const mbx = db
    .select({ mailbox: mailboxes, domain: domains })
    .from(mailboxes)
    .innerJoin(domains, eq(mailboxes.domainId, domains.id))
    .where(eq(mailboxes.id, input.mailboxId))
    .get();

  if (!mbx) throw new Error("Mailbox not found");

  const now = Date.now();
  const delayMs = Math.max(0, Math.min(30, input.undoDelaySec ?? 0)) * 1000;
  const runAt = input.scheduledAt && input.scheduledAt > now ? input.scheduledAt : now + delayMs;

  const msgId = newId("msg");
  const providerMessageId = `${msgId}@${mbx.domain.hostname}`;
  const inReplyTo = cleanMessageId(input.inReplyTo);
  const refs = (input.references ?? []).map((r) => cleanMessageId(r)).filter(Boolean) as string[];
  if (inReplyTo && !refs.includes(inReplyTo)) refs.push(inReplyTo);

  const threadId = resolveThreadId({
    mailboxId: input.mailboxId,
    inReplyTo,
    references: refs,
    subject: input.subject,
  });

  const textBody = input.text || "";
  const htmlBody = input.html || "";
  const snippet = (textBody || htmlBody.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);

  db.insert(messages)
    .values({
      id: msgId,
      mailboxId: input.mailboxId,
      direction: "outbound",
      status: "scheduled",
      folderId: null,
      threadId,
      providerMessageId,
      inReplyTo,
      referencesJson: JSON.stringify(refs),
      fromAddr: input.from,
      toAddr: input.to.join(", "),
      ccAddr: (input.cc ?? []).join(", "),
      bccAddr: (input.bcc ?? []).join(", "),
      replyTo: input.replyTo || "",
      subject: input.subject,
      snippet,
      textBody,
      htmlBody,
      rawBlobKey: null,
      isRead: true,
      isStarred: false,
      snoozedUntil: null,
      spamScore: 0,
      spamVerdict: "inbox",
      spamSignalsJson: "[]",
      scheduledAt: runAt,
      trashedAt: null,
      createdAt: now,
    })
    .run();

  // Persist outbound attachments
  for (const att of (input.attachments ?? []).slice(0, 20)) {
    const buf = Buffer.from(att.contentBase64, "base64");
    const attId = newId("att");
    const blobKey = `attachments/${attId}`;
    await blobStorage.put(blobKey, buf);
    db.insert(messageAttachments)
      .values({
        id: attId,
        messageId: msgId,
        filename: att.filename.slice(0, 255),
        contentType: (att.contentType || "application/octet-stream").slice(0, 128),
        sizeBytes: buf.length,
        contentId: null,
        disposition: "attachment",
        blobKey,
      })
      .run();
  }

  const job = enqueueJob("mail.send_outbound", { messageId: msgId }, { runAt });
  return {
    messageId: msgId,
    threadId,
    status: "scheduled",
    scheduledAt: runAt,
    jobId: job.id,
  };
}

/**
 * Undo-send / cancel scheduled send: flips message back to draft if not yet sent.
 */
export function cancelScheduledEmail(mailboxId: string, messageId: string): boolean {
  const db = getDb();
  const msg = db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.id, messageId),
        eq(messages.mailboxId, mailboxId),
        eq(messages.status, "scheduled"),
      ),
    )
    .get();

  if (!msg) return false;

  db.update(messages)
    .set({ status: "draft", scheduledAt: null })
    .where(eq(messages.id, messageId))
    .run();

  // Mark pending job as done so worker skips it
  const pendingJobs = db
    .select()
    .from(backgroundJobs)
    .where(and(eq(backgroundJobs.type, "mail.send_outbound"), eq(backgroundJobs.status, "pending")))
    .all();

  for (const job of pendingJobs) {
    try {
      const p = JSON.parse(job.payloadJson) as { messageId?: string };
      if (p.messageId === messageId) {
        db.update(backgroundJobs)
          .set({ status: "done", updatedAt: Date.now() })
          .where(eq(backgroundJobs.id, job.id))
          .run();
      }
    } catch {
      // ignore malformed payload
    }
  }

  return true;
}

async function deliverViaResend(params: {
  apiKey: string;
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
  headers: Record<string, string>;
  attachments: Array<{ filename: string; content: Buffer; contentType: string }>;
}): Promise<string | null> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: params.from,
      to: params.to,
      ...(params.cc.length ? { cc: params.cc } : {}),
      ...(params.bcc.length ? { bcc: params.bcc } : {}),
      ...(params.replyTo ? { reply_to: params.replyTo } : {}),
      subject: params.subject,
      ...(params.text ? { text: params.text } : {}),
      ...(params.html ? { html: params.html } : {}),
      headers: params.headers,
      ...(params.attachments.length
        ? {
            attachments: params.attachments.map((a) => ({
              filename: a.filename,
              content: a.content.toString("base64"),
              content_type: a.contentType,
            })),
          }
        : {}),
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Resend API error (${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await res.json()) as { id?: string };
  return data.id ?? null;
}

async function deliverViaSesV2(params: {
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  text: string;
  html: string;
}): Promise<string | null> {
  const host = `email.${params.region}.amazonaws.com`;
  const path = "/v2/email/outbound-emails";
  const body = JSON.stringify({
    FromEmailAddress: params.from,
    Destination: {
      ToAddresses: params.to,
      ...(params.cc.length ? { CcAddresses: params.cc } : {}),
      ...(params.bcc.length ? { BccAddresses: params.bcc } : {}),
    },
    Content: {
      Simple: {
        Subject: { Data: params.subject, Charset: "UTF-8" },
        Body: {
          ...(params.text ? { Text: { Data: params.text, Charset: "UTF-8" } } : {}),
          ...(params.html ? { Html: { Data: params.html, Charset: "UTF-8" } } : {}),
        },
      },
    },
  });

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = crypto.createHash("sha256").update(body).digest("hex");

  const canonicalHeaders = `content-type:application/json\nhost:${host}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = "content-type;host;x-amz-date";
  const canonicalRequest = [
    "POST",
    path,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${params.region}/ses/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    crypto.createHash("sha256").update(canonicalRequest).digest("hex"),
  ].join("\n");

  const hmac = (key: Buffer | string, data: string) =>
    crypto.createHmac("sha256", key).update(data).digest();

  const kDate = hmac(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, params.region);
  const kService = hmac(kRegion, "ses");
  const kSigning = hmac(kService, "aws4_request");
  const signature = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  const authHeader = `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const res = await fetch(`https://${host}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Amz-Date": amzDate,
      Authorization: authHeader,
    },
    body,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`SESv2 API error (${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await res.json()) as { MessageId?: string };
  return data.MessageId ?? null;
}

export async function processOutboundMessage(messageId: string): Promise<void> {
  const db = getDb();
  const row = db
    .select({ msg: messages, mbx: mailboxes, dom: domains })
    .from(messages)
    .innerJoin(mailboxes, eq(messages.mailboxId, mailboxes.id))
    .innerJoin(domains, eq(mailboxes.domainId, domains.id))
    .where(eq(messages.id, messageId))
    .get();

  if (!row || row.msg.status !== "scheduled") {
    return; // Cancelled / already sent
  }

  const { msg, mbx, dom } = row;
  const attRows = db
    .select()
    .from(messageAttachments)
    .where(eq(messageAttachments.messageId, msg.id))
    .all();

  const attachments: Array<{ filename: string; content: Buffer; contentType: string }> = [];
  for (const a of attRows) {
    const data = await blobStorage.get(a.blobKey);
    if (data) {
      attachments.push({
        filename: a.filename,
        content: data,
        contentType: a.contentType,
      });
    }
  }

  const toList = msg.toAddr
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const ccList = msg.ccAddr
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const bccList = msg.bccAddr
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const refs = JSON.parse(msg.referencesJson) as string[];
  const headers: Record<string, string> = {};
  if (msg.providerMessageId) headers["Message-ID"] = `<${msg.providerMessageId}>`;
  if (msg.inReplyTo) headers["In-Reply-To"] = `<${msg.inReplyTo}>`;
  if (refs.length) headers["References"] = refs.map((r) => `<${r}>`).join(" ");

  const mailCfg = getEffectiveIntegrationConfig();
  const mode = dom.sendingMode;

  if (mode === "resend" && mailCfg.resendApiKey) {
    await deliverViaResend({
      apiKey: mailCfg.resendApiKey,
      from: msg.fromAddr,
      to: toList,
      cc: ccList,
      bcc: bccList,
      replyTo: msg.replyTo || undefined,
      subject: msg.subject,
      text: msg.textBody,
      html: msg.htmlBody,
      headers,
      attachments,
    });
  } else if (
    mode === "ses" &&
    mailCfg.sesRegion &&
    mailCfg.sesAccessKeyId &&
    mailCfg.sesSecretAccessKey
  ) {
    await deliverViaSesV2({
      region: mailCfg.sesRegion,
      accessKeyId: mailCfg.sesAccessKeyId,
      secretAccessKey: mailCfg.sesSecretAccessKey,
      from: msg.fromAddr,
      to: toList,
      cc: ccList,
      bcc: bccList,
      subject: msg.subject,
      text: msg.textBody,
      html: msg.htmlBody,
    });
  } else if (mailCfg.smtpUrl) {
    const transporter = nodemailer.createTransport(mailCfg.smtpUrl);
    await transporter.sendMail({
      from: msg.fromAddr,
      to: toList,
      cc: ccList.length ? ccList : undefined,
      bcc: bccList.length ? bccList : undefined,
      replyTo: msg.replyTo || undefined,
      subject: msg.subject,
      text: msg.textBody || undefined,
      html: msg.htmlBody || undefined,
      messageId: msg.providerMessageId ? `<${msg.providerMessageId}>` : undefined,
      inReplyTo: msg.inReplyTo ? `<${msg.inReplyTo}>` : undefined,
      references: refs.length ? refs.map((r) => `<${r}>`) : undefined,
      attachments: attachments.map((a) => ({
        filename: a.filename,
        content: a.content,
        contentType: a.contentType,
      })),
    });
  } else {
    throw new Error(
      `No outbound mail transport configured (add API keys in Admin → Integrations or set SMTP_URL / RESEND_API_KEY / SES_* for sendingMode="${mode}")`,
    );
  }

  db.update(messages)
    .set({ status: "sent", scheduledAt: null })
    .where(eq(messages.id, msg.id))
    .run();

  wsHub.sendToUser(mbx.ownerUserId, {
    type: "mail.sent",
    payload: { messageId: msg.id, mailboxId: mbx.id, threadId: msg.threadId },
  });
}

export function registerOutboundMailJob(): void {
  registerJobHandler("mail.send_outbound", async (payload) => {
    const messageId = String(payload.messageId || "");
    if (!messageId) return;
    await processOutboundMessage(messageId);
  });
}
