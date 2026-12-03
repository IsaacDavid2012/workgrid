import { count, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/index";
import {
  bookingTypes,
  domains,
  mailboxes,
  mailboxMembers,
  notes,
  users,
} from "@/db/schema";
import { encryptSecret } from "@/lib/crypto";
import { apiError, apiOk, getClientIp, verifyCsrfOrigin } from "@/lib/http";
import { newId } from "@/lib/id";
import { rateLimiter } from "@/lib/rate-limit";
import { writeAuditLog } from "@/modules/auth/audit";
import { hashPassword, validatePasswordStrength } from "@/modules/auth/password";
import { createSession, setSessionCookie } from "@/modules/auth/session";
import { DEFAULT_AVAILABILITY } from "@/modules/booking/service";
import { updateBranding } from "@/modules/branding/service";
import {
  ensureInboundWebhookSecret,
  getPublicIntegrationStatus,
  saveIntegrationSecrets,
} from "@/modules/integrations/service";
import { generateDkimKeyPair } from "@/modules/mail/dns";
import { getOrCreateNotificationPrefs } from "@/modules/notifications/service";
import { ensureVapidKeys } from "@/modules/notifications/vapid";

export const dynamic = "force-dynamic";

const IntegrationsSchema = z
  .object({
    outboundMode: z.enum(["none", "resend", "smtp", "ses"]).optional().default("none"),
    resendApiKey: z.string().max(256).optional(),
    smtpUrl: z.string().max(512).optional(),
    sesRegion: z.string().max(64).optional(),
    sesAccessKeyId: z.string().max(128).optional(),
    sesSecretAccessKey: z.string().max(256).optional(),
    inboundWebhookSecret: z.string().max(256).optional(),
    aiApiKey: z.string().max(256).optional(),
    aiApiUrl: z.string().max(512).optional(),
    aiModel: z.string().max(128).optional(),
    primaryDomain: z.string().max(253).optional(),
    receivingMode: z.enum(["smtp", "relay", "resend", "ses"]).optional().default("relay"),
  })
  .optional();

const SetupSchema = z.object({
  email: z.string().email().max(254),
  displayName: z.string().min(1).max(80),
  password: z.string().min(10).max(128),
  timeZone: z.string().min(1).max(64).optional().default("UTC"),
  branding: z
    .object({
      appName: z.string().min(1).max(64).optional(),
      tagline: z.string().max(160).optional(),
      accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    })
    .optional(),
  integrations: IntegrationsSchema,
  autoProvision: z.boolean().optional().default(false),
});

export async function POST(req: Request) {
  const csrf = verifyCsrfOrigin(req);
  if (!csrf.ok) {
    return apiError(403, "CSRF_FAILED", csrf.reason || "CSRF validation failed");
  }

  const ip = getClientIp(req);
  const rl = rateLimiter.check(`setup:${ip}`, 10, 60_000);
  if (!rl.allowed) {
    return apiError(429, "RATE_LIMITED", "Too many setup attempts", undefined, {
      "Retry-After": String(rl.retryAfterSec),
    });
  }

  const db = getDb();
  const existing = db.select({ total: count() }).from(users).get();
  if ((existing?.total ?? 0) > 0) {
    return apiError(409, "CONFLICT", "Setup has already been completed");
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = SetupSchema.safeParse(body);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      fields[issue.path.join(".") || "body"] = issue.message;
    }
    return apiError(400, "VALIDATION_ERROR", "Invalid setup input", fields);
  }

  const { email, displayName, password, timeZone, branding, integrations, autoProvision } =
    parsed.data;
  const pwCheck = validatePasswordStrength(password);
  if (!pwCheck.ok) {
    return apiError(400, "VALIDATION_ERROR", pwCheck.reason || "Weak password", {
      password: pwCheck.reason || "Weak password",
    });
  }

  let updatedBranding;
  try {
    updatedBranding = branding ? updateBranding(branding) : updateBranding({});
  } catch (err) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      err instanceof Error ? err.message : "Invalid branding settings",
    );
  }

  const now = Date.now();
  const userId = newId("usr");
  const normalizedEmail = email.toLowerCase().trim();
  const cleanDisplayName = displayName.trim();
  const passwordHash = await hashPassword(password);

  // Re-check inside insert to prevent race condition
  const doubleCheck = db.select({ total: count() }).from(users).get();
  if ((doubleCheck?.total ?? 0) > 0) {
    return apiError(409, "CONFLICT", "Setup has already been completed");
  }

  db.insert(users)
    .values({
      id: userId,
      email: normalizedEmail,
      displayName: cleanDisplayName,
      passwordHash,
      role: "admin",
      timeZone,
      locale: "en",
      avatarKey: null,
      totpSecretEnc: null,
      totpEnabled: false,
      recoveryCodesHash: null,
      disabled: false,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  // Save encrypted integration API keys if provided
  if (integrations) {
    saveIntegrationSecrets({
      outboundMode: integrations.outboundMode,
      resendApiKey: integrations.resendApiKey,
      smtpUrl: integrations.smtpUrl,
      sesRegion: integrations.sesRegion,
      sesAccessKeyId: integrations.sesAccessKeyId,
      sesSecretAccessKey: integrations.sesSecretAccessKey,
      inboundWebhookSecret: integrations.inboundWebhookSecret,
      aiApiKey: integrations.aiApiKey,
      aiApiUrl: integrations.aiApiUrl,
      aiModel: integrations.aiModel,
    });
  }

  const provisioned: {
    domain?: string;
    mailboxAddress?: string;
    bookingSlug?: string;
    inboundWebhookSecret?: string;
    vapidReady?: boolean;
    starterNoteId?: string;
  } = {};

  if (autoProvision || integrations) {
    // 1. Ensure inbound webhook secret exists so Cloudflare Email Worker is ready immediately
    provisioned.inboundWebhookSecret = ensureInboundWebhookSecret();

    // 2. Auto-provision primary domain + admin personal mailbox
    const [emailLocalRaw, emailDomainRaw] = normalizedEmail.split("@");
    const hostname = (integrations?.primaryDomain?.trim() || emailDomainRaw || "").toLowerCase();
    const localPart = (emailLocalRaw || "admin").replace(/[^a-z0-9._-]/gi, "").toLowerCase() || "admin";

    let mailboxId: string | null = null;
    if (hostname && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(hostname)) {
      let domainRow = db.select().from(domains).where(eq(domains.hostname, hostname)).get();
      if (!domainRow) {
        const sendingMode =
          integrations?.outboundMode === "resend" || integrations?.outboundMode === "ses"
            ? integrations.outboundMode
            : "smtp";
        const { privateKeyPem, publicKeyBase64 } = generateDkimKeyPair();
        const domainId = newId("dom");
        db.insert(domains)
          .values({
            id: domainId,
            hostname,
            status: "active",
            receivingMode: integrations?.receivingMode || "relay",
            sendingMode,
            dkimSelector: "workgrid",
            dkimPrivateKeyEnc: encryptSecret(privateKeyPem),
            dkimPublicKey: publicKeyBase64,
            createdAt: now,
          })
          .run();
        domainRow = db.select().from(domains).where(eq(domains.id, domainId)).get();
      }

      if (domainRow) {
        provisioned.domain = domainRow.hostname;
        const mbxId = newId("mbx");
        db.insert(mailboxes)
          .values({
            id: mbxId,
            domainId: domainRow.id,
            ownerUserId: userId,
            localPart,
            displayName: cleanDisplayName,
            type: "personal",
            signatureHtml: "",
            autoReplyJson: null,
            disabled: false,
            createdAt: now,
          })
          .run();
        db.insert(mailboxMembers)
          .values({
            mailboxId: mbxId,
            userId,
            role: "owner",
          })
          .onConflictDoNothing()
          .run();
        mailboxId = mbxId;
        provisioned.mailboxAddress = `${localPart}@${domainRow.hostname}`;
      }
    }

    // 3. Auto-provision default 30-min Public Booking page
    const slug = "30min";
    const existingSlug = db.select().from(bookingTypes).where(eq(bookingTypes.slug, slug)).get();
    if (!existingSlug) {
      db.insert(bookingTypes)
        .values({
          id: newId("bkt"),
          userId,
          slug,
          title: "30-Minute Meeting",
          description: `Book a 30-minute session with ${cleanDisplayName}.`,
          durationMinutes: 30,
          bufferBeforeMin: 0,
          bufferAfterMin: 10,
          location: "Online",
          availabilityJson: JSON.stringify(DEFAULT_AVAILABILITY),
          minNoticeHours: 2,
          maxDaysAhead: 60,
          dailyLimit: 0,
          active: true,
          mailboxId,
          createdAt: now,
        })
        .run();
      provisioned.bookingSlug = slug;
    }

    // 4. Auto-initialize VAPID push keys + default notification preferences (8:00 AM digest + 2h/30m/5m reminders)
    try {
      ensureVapidKeys();
      provisioned.vapidReady = true;
    } catch {
      provisioned.vapidReady = false;
    }
    getOrCreateNotificationPrefs(userId);

    // 5. Create a helpful Welcome starter note
    const noteId = newId("nte");
    db.insert(notes)
      .values({
        id: noteId,
        userId,
        folderId: null,
        title: `Welcome to ${updatedBranding.appName}`,
        contentMd: [
          `# Welcome to ${updatedBranding.appName}`,
          "",
          "Your workspace was auto-configured during setup:",
          provisioned.mailboxAddress ? `- **Mailbox:** \`${provisioned.mailboxAddress}\`` : "",
          provisioned.bookingSlug ? `- **Public Booking Page:** \`/book/${provisioned.bookingSlug}\`` : "",
          "- **Notifications:** Daily 8:00 AM Digest & 2h / 30m / 5m reminders enabled",
          "- **API Keys & Integrations:** Manage anytime under **Admin → Integrations**",
          "",
          "Tip: Press `Cmd/Ctrl + K` anywhere to search Mail, Calendar, Notes, RSS, and Contacts.",
        ]
          .filter(Boolean)
          .join("\n"),
        isPinned: true,
        isArchived: false,
        shareToken: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    provisioned.starterNoteId = noteId;
  }

  const userAgent = req.headers.get("user-agent") || "";
  const { rawToken } = createSession(userId, ip, userAgent);

  writeAuditLog({
    userId,
    actorType: "user",
    action: "setup.completed",
    targetType: "user",
    targetId: userId,
    ip,
    metadata: {
      email: normalizedEmail,
      appName: updatedBranding.appName,
      autoProvisioned: Boolean(autoProvision || integrations),
      domain: provisioned.domain || null,
    },
  });

  const res = apiOk(
    {
      user: {
        id: userId,
        email: normalizedEmail,
        displayName: cleanDisplayName,
        role: "admin",
        timeZone,
        totpEnabled: false,
      },
      branding: updatedBranding,
      integrations: getPublicIntegrationStatus(),
      provisioned,
    },
    201,
  );
  setSessionCookie(res, rawToken);
  return res;
}
