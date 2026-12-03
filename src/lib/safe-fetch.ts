import dns from "node:dns/promises";
import net from "node:net";

const MAX_REDIRECTS = 5;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024; // 5 MB

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let num = 0;
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return null;
    const oct = Number(p);
    if (oct < 0 || oct > 255) return null;
    num = (num << 8) | oct;
  }
  return num >>> 0;
}

function inCidr4(ipInt: number, baseIp: string, prefixLen: number): boolean {
  const base = ipv4ToInt(baseIp);
  if (base === null) return false;
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (base & mask);
}

/**
 * Returns true if the given IPv4 or IPv6 address is loopback, private (RFC1918),
 * link-local / cloud metadata (169.254.169.254), Tailscale/CGNAT (100.64.0.0/10),
 * IPv6 ULA (fc00::/7), link-local (fe80::/10), multicast, or unspecified.
 */
export function isBlockedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const version = net.isIP(ip);

  if (version === 4) {
    const n = ipv4ToInt(ip);
    if (n === null) return true;
    return (
      inCidr4(n, "0.0.0.0", 8) ||
      inCidr4(n, "10.0.0.0", 8) ||
      inCidr4(n, "100.64.0.0", 10) || // CGNAT / Tailscale
      inCidr4(n, "127.0.0.0", 8) || // Loopback
      inCidr4(n, "169.254.0.0", 16) || // Link-local & AWS/GCP/Azure metadata
      inCidr4(n, "172.16.0.0", 12) || // RFC1918
      inCidr4(n, "192.0.0.0", 24) ||
      inCidr4(n, "192.0.2.0", 24) ||
      inCidr4(n, "192.168.0.0", 16) || // RFC1918
      inCidr4(n, "198.18.0.0", 15) ||
      inCidr4(n, "198.51.100.0", 24) ||
      inCidr4(n, "203.0.113.0", 24) ||
      inCidr4(n, "224.0.0.0", 4) || // Multicast
      inCidr4(n, "240.0.0.0", 4) // Reserved / Broadcast
    );
  }

  if (version === 6) {
    // Strip zone index if present (e.g. fe80::1%eth0)
    const clean = ip.split("%")[0] || ip;
    if (clean === "::" || clean === "::1") return true;

    // IPv4-mapped IPv6 (::ffff:127.0.0.1 or ::ffff:7f00:1)
    if (clean.startsWith("::ffff:")) {
      const rest = clean.slice(7);
      if (net.isIP(rest) === 4) return isBlockedIp(rest);
      const hexParts = rest.split(":");
      if (hexParts.length === 2) {
        const hi = parseInt(hexParts[0]!, 16);
        const lo = parseInt(hexParts[1]!, 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
          const v4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
          return isBlockedIp(v4);
        }
      }
      return true;
    }

    // Check first 16-bit hextet
    const firstPart = clean.split(":")[0] || "0";
    const firstHex = parseInt(firstPart, 16);
    if (Number.isNaN(firstHex)) return true;

    // fc00::/7 (Unique Local Addresses: fc00..fdff)
    if ((firstHex & 0xfe00) === 0xfc00) return true;
    // fe80::/10 (Link-local: fe80..febf)
    if ((firstHex & 0xffc0) === 0xfe80) return true;
    // ff00::/8 (Multicast)
    if ((firstHex & 0xff00) === 0xff00) return true;

    return false;
  }

  return true;
}

export type LookupFn = (hostname: string) => Promise<Array<{ address: string }>>;

const defaultLookup: LookupFn = async (hostname) => {
  return dns.lookup(hostname, { all: true });
};

/**
 * Validates URL scheme (http/https), port (80/443 only), and DNS resolution against SSRF blocklist.
 */
export async function validatePublicUrl(
  rawUrl: string,
  lookup: LookupFn = defaultLookup,
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Disallowed URL scheme: ${url.protocol}`);
  }

  if (url.username || url.password) {
    throw new Error("Credentials in URL are not allowed");
  }

  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new Error(`Disallowed port: ${url.port} (only 80 and 443 allowed)`);
  }

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!hostname || hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local")) {
    throw new Error(`Blocked internal hostname: ${hostname}`);
  }

  // Direct IP literal check
  if (net.isIP(hostname) !== 0) {
    if (isBlockedIp(hostname)) {
      throw new Error(`Blocked private/reserved IP: ${hostname}`);
    }
    return url;
  }

  // DNS-first resolution check
  const records = await lookup(hostname);
  if (!records || records.length === 0) {
    throw new Error(`DNS resolution returned no addresses for ${hostname}`);
  }
  for (const rec of records) {
    if (isBlockedIp(rec.address)) {
      throw new Error(`Hostname ${hostname} resolved to blocked IP ${rec.address}`);
    }
  }

  return url;
}

export interface SafeFetchOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  lookup?: LookupFn;
  fetchImpl?: typeof fetch;
}

export interface SafeFetchResponse {
  url: string;
  status: number;
  headers: Headers;
  body: Buffer;
}

export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchResponse> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECTS;
  const lookup = options.lookup ?? defaultLookup;
  const fetchFn = options.fetchImpl ?? fetch;

  let currentUrl = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const validated = await validatePublicUrl(currentUrl, lookup);

    const res = await fetchFn(validated.toString(), {
      method: "GET",
      redirect: "manual",
      headers: {
        "User-Agent": "WorkGrid/1.0 (+https://workgrid.local)",
        ...(options.headers ?? {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });

    // Follow HTTP 301/302/303/307/308 redirects manually, re-validating every hop!
    if (
      res.status === 301 ||
      res.status === 302 ||
      res.status === 303 ||
      res.status === 307 ||
      res.status === 308
    ) {
      const loc = res.headers.get("location");
      if (!loc) {
        throw new Error(`Redirect (${res.status}) missing Location header`);
      }
      if (hop === maxRedirects) {
        throw new Error(`Too many redirects (max ${maxRedirects})`);
      }
      currentUrl = new URL(loc, validated).toString();
      continue;
    }

    // 304 Not Modified has no body
    if (res.status === 304) {
      return {
        url: validated.toString(),
        status: 304,
        headers: res.headers,
        body: Buffer.alloc(0),
      };
    }

    // Stream body with strict byte cap
    const contentLength = Number(res.headers.get("content-length") || 0);
    if (contentLength > maxBytes) {
      throw new Error(`Response size (${contentLength} bytes) exceeds ${maxBytes} byte limit`);
    }

    const reader = res.body?.getReader();
    if (!reader) {
      return {
        url: validated.toString(),
        status: res.status,
        headers: res.headers,
        body: Buffer.alloc(0),
      };
    }

    const chunks: Buffer[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`Response exceeded maximum size of ${maxBytes} bytes`);
      }
      chunks.push(Buffer.from(value));
    }

    return {
      url: validated.toString(),
      status: res.status,
      headers: res.headers,
      body: Buffer.concat(chunks),
    };
  }

  throw new Error("Exceeded redirect limit");
}
