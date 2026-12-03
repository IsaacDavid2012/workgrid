import crypto from "node:crypto";
import nodemailer from "nodemailer";
import { getEffectiveIntegrationConfig } from "../integrations/service";

export interface ProviderDnsRecord {
  record: string; // e.g. "DKIM", "SPF", "MX"
  name: string;
  type: "TXT" | "MX" | "CNAME";
  value: string;
  priority?: number;
  status: string; // "verified" | "pending" | "not_started" | ...
}

export interface ResendDomainSyncResult {
  configured: boolean;
  domainId?: string;
  status?: string;
  records: ProviderDnsRecord[];
  error?: string;
}

/**
 * Fetches (or registers) a domain in Resend using the saved API key and returns
 * the exact DNS records Resend requires, optionally triggering a live verification check.
 */
export async function syncResendDomainRecords(params: {
  apiKey: string;
  hostname: string;
  triggerVerify?: boolean;
}): Promise<ResendDomainSyncResult> {
  const { apiKey, hostname, triggerVerify } = params;
  if (!apiKey) return { configured: false, records: [] };

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  };

  try {
    // 1. List existing domains in Resend
    const listRes = await fetch("https://api.resend.com/domains", {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (!listRes.ok) {
      const txt = await listRes.text().catch(() => "");
      return {
        configured: true,
        records: [],
        error:
          listRes.status === 401 || listRes.status === 403
            ? "Resend API key was rejected (401/403). Double-check your key in Integrations."
            : `Resend API error (${listRes.status}): ${txt.slice(0, 180)}`,
      };
    }

    const listData = (await listRes.json()) as {
      data?: Array<{ id: string; name: string; status: string }>;
    };
    let domain = listData.data?.find(
      (d) => d.name.toLowerCase() === hostname.toLowerCase(),
    );

    // 2. Register domain automatically in Resend if not found
    if (!domain) {
      const createRes = await fetch("https://api.resend.com/domains", {
        method: "POST",
        headers,
        body: JSON.stringify({ name: hostname }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!createRes.ok) {
        const txt = await createRes.text().catch(() => "");
        return {
          configured: true,
          records: [],
          error: `Could not register ${hostname} in Resend (${createRes.status}): ${txt.slice(0, 200)}`,
        };
      }
      const created = (await createRes.json()) as {
        id: string;
        name: string;
        status: string;
      };
      domain = created;
    }

    // 3. Optionally trigger Resend verification
    if (triggerVerify && domain.id) {
      await fetch(`https://api.resend.com/domains/${encodeURIComponent(domain.id)}/verify`, {
        method: "POST",
        headers,
        signal: AbortSignal.timeout(10_000),
      }).catch(() => {});
    }

    // 4. Fetch full domain details including exact DNS records
    const detailRes = await fetch(
      `https://api.resend.com/domains/${encodeURIComponent(domain.id)}`,
      { headers, signal: AbortSignal.timeout(10_000) },
    );
    if (!detailRes.ok) {
      return {
        configured: true,
        domainId: domain.id,
        status: domain.status,
        records: [],
      };
    }

    const detail = (await detailRes.json()) as {
      id: string;
      status: string;
      records?: Array<{
        record?: string;
        name?: string;
        type?: string;
        value?: string;
        priority?: number;
        status?: string;
      }>;
    };

    const records: ProviderDnsRecord[] = (detail.records ?? [])
      .filter((r) => r.name && r.value && r.type)
      .map((r) => ({
        record: r.record || r.type || "DNS",
        name: String(r.name),
        type: (r.type === "MX" || r.type === "CNAME" ? r.type : "TXT") as "TXT" | "MX" | "CNAME",
        value: String(r.value),
        ...(typeof r.priority === "number" ? { priority: r.priority } : {}),
        status: r.status || "pending",
      }));

    return {
      configured: true,
      domainId: detail.id,
      status: detail.status,
      records,
    };
  } catch (err) {
    return {
      configured: true,
      records: [],
      error: err instanceof Error ? err.message : "Network error contacting Resend",
    };
  }
}

/**
 * Sends an immediate live test email using the saved encrypted provider credentials
 * so users can verify outbound delivery right inside the setup wizard.
 */
export async function sendImmediateTestEmail(params: {
  from: string;
  to: string;
  appName: string;
}): Promise<{ ok: boolean; provider?: string; messageId?: string; error?: string }> {
  const cfg = getEffectiveIntegrationConfig();
  const subject = `${params.appName} — Email Setup Test`;
  const text = `Congratulations! Your self-hosted ${params.appName} workspace is sending emails successfully from ${params.from}.`;
  const html = `<p><strong>Congratulations!</strong> Your self-hosted ${params.appName} workspace is sending emails successfully from <code>${params.from}</code>.</p>`;

  try {
    if (cfg.outboundMode === "resend" && cfg.resendApiKey) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: params.from,
          to: [params.to],
          subject,
          text,
          html,
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        return {
          ok: false,
          provider: "resend",
          error: `Resend rejected test email (${res.status}): ${errText.slice(0, 260)}`,
        };
      }
      const data = (await res.json()) as { id?: string };
      return { ok: true, provider: "resend", messageId: data.id };
    }

    if (cfg.outboundMode === "smtp" && cfg.smtpUrl) {
      const transporter = nodemailer.createTransport(cfg.smtpUrl);
      const info = await transporter.sendMail({
        from: params.from,
        to: params.to,
        subject,
        text,
        html,
      });
      return { ok: true, provider: "smtp", messageId: info.messageId };
    }

    if (
      cfg.outboundMode === "ses" &&
      cfg.sesRegion &&
      cfg.sesAccessKeyId &&
      cfg.sesSecretAccessKey
    ) {
      const host = `email.${cfg.sesRegion}.amazonaws.com`;
      const path = "/v2/email/outbound-emails";
      const body = JSON.stringify({
        FromEmailAddress: params.from,
        Destination: { ToAddresses: [params.to] },
        Content: {
          Simple: {
            Subject: { Data: subject, Charset: "UTF-8" },
            Body: {
              Text: { Data: text, Charset: "UTF-8" },
              Html: { Data: html, Charset: "UTF-8" },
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
      const canonicalRequest = ["POST", path, "", canonicalHeaders, signedHeaders, payloadHash].join("\n");
      const scope = `${dateStamp}/${cfg.sesRegion}/ses/aws4_request`;
      const stringToSign = [
        "AWS4-HMAC-SHA256",
        amzDate,
        scope,
        crypto.createHash("sha256").update(canonicalRequest).digest("hex"),
      ].join("\n");
      const hmac = (k: Buffer | string, d: string) => crypto.createHmac("sha256", k).update(d).digest();
      const kSigning = hmac(hmac(hmac(hmac(`AWS4${cfg.sesSecretAccessKey}`, dateStamp), cfg.sesRegion), "ses"), "aws4_request");
      const sig = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");

      const res = await fetch(`https://${host}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Amz-Date": amzDate,
          Authorization: `AWS4-HMAC-SHA256 Credential=${cfg.sesAccessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${sig}`,
        },
        body,
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        return { ok: false, provider: "ses", error: `AWS SES error (${res.status}): ${errText.slice(0, 260)}` };
      }
      const data = (await res.json()) as { MessageId?: string };
      return { ok: true, provider: "ses", messageId: data.MessageId };
    }

    return {
      ok: false,
      error: "No outbound mail provider is configured yet. Add a Resend, SMTP, or AWS SES key first.",
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to send test email",
    };
  }
}

/**
 * Automatically upserts DNS records into a user's Cloudflare zone using a scoped Cloudflare API Token.
 * Token is used in-memory only and never persisted to disk.
 */
export async function applyDnsRecordsToCloudflare(params: {
  apiToken: string;
  hostname: string;
  records: Array<{ type: "TXT" | "MX" | "CNAME"; name: string; value: string; priority?: number }>;
}): Promise<{
  ok: boolean;
  zoneName?: string;
  created: number;
  updated: number;
  errors: string[];
}> {
  const { apiToken, hostname, records } = params;
  const headers = {
    Authorization: `Bearer ${apiToken.trim()}`,
    "Content-Type": "application/json",
  };

  // Walk domain labels (e.g. mail.acme.com -> acme.com) to find the Cloudflare zone
  const labels = hostname.toLowerCase().split(".").filter(Boolean);
  let zone: { id: string; name: string } | undefined;

  for (let i = 0; i <= Math.max(0, labels.length - 2); i++) {
    const candidate = labels.slice(i).join(".");
    const zRes = await fetch(
      `https://api.cloudflare.com/client/v4/zones?name=${encodeURIComponent(candidate)}`,
      { headers, signal: AbortSignal.timeout(10_000) },
    );
    if (!zRes.ok) {
      return {
        ok: false,
        created: 0,
        updated: 0,
        errors: [`Cloudflare rejected API token (HTTP ${zRes.status}). Ensure Zone:DNS:Edit permission.`],
      };
    }
    const zData = (await zRes.json()) as {
      success: boolean;
      result?: Array<{ id: string; name: string }>;
    };
    if (zData.result && zData.result.length > 0) {
      zone = zData.result[0];
      break;
    }
  }

  if (!zone) {
    return {
      ok: false,
      created: 0,
      updated: 0,
      errors: [`No Cloudflare zone found matching "${hostname}".`],
    };
  }

  let created = 0;
  let updated = 0;
  const errors: string[] = [];

  for (const rec of records) {
    const fqdn =
      rec.name === "@" || rec.name === zone.name
        ? zone.name
        : rec.name.endsWith(`.${zone.name}`)
          ? rec.name
          : `${rec.name}.${zone.name}`;

    try {
      const existingRes = await fetch(
        `https://api.cloudflare.com/client/v4/zones/${zone.id}/dns_records?type=${rec.type}&name=${encodeURIComponent(fqdn)}`,
        { headers, signal: AbortSignal.timeout(10_000) },
      );
      const existingData = (await existingRes.json()) as {
        result?: Array<{ id: string; content: string }>;
      };
      const match = existingData.result?.find((r) => r.content === rec.value);
      if (match) {
        updated += 1;
        continue;
      }

      const payload: Record<string, unknown> = {
        type: rec.type,
        name: fqdn,
        content: rec.value,
        ttl: 1, // Auto
        proxied: false,
      };
      if (rec.type === "MX") {
        payload.priority = rec.priority ?? 10;
      }

      const createRes = await fetch(
        `https://api.cloudflare.com/client/v4/zones/${zone.id}/dns_records`,
        {
          method: "POST",
          headers,
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(10_000),
        },
      );
      const createData = (await createRes.json()) as {
        success: boolean;
        errors?: Array<{ message: string }>;
      };
      if (createData.success) {
        created += 1;
      } else {
        errors.push(
          `${rec.type} ${fqdn}: ${createData.errors?.[0]?.message || `HTTP ${createRes.status}`}`,
        );
      }
    } catch (err) {
      errors.push(`${rec.type} ${fqdn}: ${err instanceof Error ? err.message : "Request failed"}`);
    }
  }

  return {
    ok: errors.length === 0,
    zoneName: zone.name,
    created,
    updated,
    errors,
  };
}
