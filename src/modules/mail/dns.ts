import dns from "node:dns/promises";
import crypto from "node:crypto";

export interface DnsCheckItem {
  recordType: "MX" | "SPF" | "DKIM" | "DMARC";
  host: string;
  status: "pass" | "warn" | "fail";
  found: string[];
  recommended: string;
  detail: string;
}

export interface DomainDnsHealth {
  hostname: string;
  checkedAt: number;
  checks: DnsCheckItem[];
}

export function generateDkimKeyPair(): {
  privateKeyPem: string;
  publicKeyBase64: string;
} {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  const publicKeyBase64 = publicKey
    .replace(/-----BEGIN PUBLIC KEY-----/g, "")
    .replace(/-----END PUBLIC KEY-----/g, "")
    .replace(/\s+/g, "");

  return { privateKeyPem: privateKey, publicKeyBase64 };
}

async function safeResolveTxt(host: string): Promise<string[]> {
  try {
    const records = await dns.resolveTxt(host);
    return records.map((chunks) => chunks.join(""));
  } catch {
    return [];
  }
}

async function safeResolveMx(host: string): Promise<string[]> {
  try {
    const records = await dns.resolveMx(host);
    return records
      .sort((a, b) => a.priority - b.priority)
      .map((r) => `${r.priority} ${r.exchange}`);
  } catch {
    return [];
  }
}

export async function checkDomainDnsHealth(params: {
  hostname: string;
  dkimSelector: string;
  dkimPublicKey?: string | null;
  receivingMode: string;
}): Promise<DomainDnsHealth> {
  const { hostname, dkimSelector, dkimPublicKey, receivingMode } = params;
  const dkimHost = `${dkimSelector}._domainkey.${hostname}`;
  const dmarcHost = `_dmarc.${hostname}`;

  const [mxRecords, rootTxt, dkimTxt, dmarcTxt] = await Promise.all([
    safeResolveMx(hostname),
    safeResolveTxt(hostname),
    safeResolveTxt(dkimHost),
    safeResolveTxt(dmarcHost),
  ]);

  const spfRecords = rootTxt.filter((t) => t.toLowerCase().startsWith("v=spf1"));
  const dmarcRecords = dmarcTxt.filter((t) => t.toLowerCase().startsWith("v=dmarc1"));
  const dkimRecords = dkimTxt.filter((t) => t.toLowerCase().includes("v=dkim1") || t.includes("p="));

  const mxRecommended =
    receivingMode === "relay"
      ? "Cloudflare Email Routing MX records (auto-configured by Cloudflare)"
      : `10 mail.${hostname}`;

  const dkimRecommended = dkimPublicKey
    ? `v=DKIM1; k=rsa; p=${dkimPublicKey}`
    : "v=DKIM1; k=rsa; p=<your-provider-or-generated-public-key>";

  const checks: DnsCheckItem[] = [
    {
      recordType: "MX",
      host: hostname,
      status: mxRecords.length > 0 ? "pass" : "fail",
      found: mxRecords,
      recommended: mxRecommended,
      detail:
        mxRecords.length > 0
          ? `Found ${mxRecords.length} MX record(s)`
          : "No MX records found — inbound mail cannot be routed to this domain",
    },
    {
      recordType: "SPF",
      host: hostname,
      status:
        spfRecords.length === 1
          ? "pass"
          : spfRecords.length > 1
            ? "warn"
            : "fail",
      found: spfRecords,
      recommended: "v=spf1 include:_spf.mx.cloudflare.net ~all",
      detail:
        spfRecords.length === 1
          ? "Valid SPF TXT record present"
          : spfRecords.length > 1
            ? "Multiple SPF records detected — combine into a single v=spf1 record"
            : "No SPF record found — outbound mail may be marked as spam",
    },
    {
      recordType: "DKIM",
      host: dkimHost,
      status: dkimRecords.length > 0 ? "pass" : "warn",
      found: dkimRecords,
      recommended: dkimRecommended,
      detail:
        dkimRecords.length > 0
          ? `DKIM record found at ${dkimHost}`
          : `No DKIM TXT record found at ${dkimHost}`,
    },
    {
      recordType: "DMARC",
      host: dmarcHost,
      status: dmarcRecords.length > 0 ? "pass" : "warn",
      found: dmarcRecords,
      recommended: `v=DMARC1; p=quarantine; rua=mailto:postmaster@${hostname}`,
      detail:
        dmarcRecords.length > 0
          ? "DMARC policy record present"
          : "No DMARC record found — recommended to protect domain reputation",
    },
  ];

  return {
    hostname,
    checkedAt: Date.now(),
    checks,
  };
}
