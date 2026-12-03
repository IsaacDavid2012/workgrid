import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetConfigForTests } from "@/lib/config";
import { getClientIp } from "@/lib/http";
import { RateLimiter } from "@/lib/rate-limit";
import { isBlockedIp } from "@/lib/safe-fetch";
import { extractSessionTokenFromRequest } from "@/modules/auth/session";
import { resolveMountedPath } from "@/modules/files/mounted";
import { parseFeedDocument } from "@/modules/rss/parser";

let tmpMount: string;

beforeAll(() => {
  tmpMount = fs.mkdtempSync(path.join(os.tmpdir(), "workgrid-sec-mount-"));
  fs.writeFileSync(path.join(tmpMount, ".env"), "SECRET=123");
  fs.writeFileSync(path.join(tmpMount, "safe.txt"), "hello");
  process.env.MOUNTED_DIR = tmpMount;
  resetConfigForTests();
});

afterAll(() => {
  delete process.env.MOUNTED_DIR;
  delete process.env.TRUST_PROXY;
  resetConfigForTests();
  fs.rmSync(tmpMount, { recursive: true, force: true });
});

describe("Security Hardening Regression Suite", () => {
  it("does not throw on malformed percent-encoded session cookie", () => {
    const req = new Request("http://localhost:3000/api/v1/auth/me", {
      headers: { cookie: "wg_session=%E0%A4%A" },
    });
    expect(extractSessionTokenFromRequest(req)).toBeNull();
  });

  it("uses rightmost X-Forwarded-For hop and ignores spoofed CF-Connecting-IP when TRUST_PROXY=1", () => {
    process.env.TRUST_PROXY = "1";
    resetConfigForTests();
    const req = new Request("http://localhost:3000/api/v1/auth/login", {
      headers: {
        "cf-connecting-ip": "1.2.3.4",
        "x-forwarded-for": "9.9.9.9, 203.0.113.55",
      },
    });
    expect(getClientIp(req)).toBe("203.0.113.55");
  });

  it("blocks NAT64, 6to4, IPv4-compatible, and expanded loopback IPv6 addresses in SSRF filter", () => {
    expect(isBlockedIp("0:0:0:0:0:0:0:1")).toBe(true);
    expect(isBlockedIp("64:ff9b::127.0.0.1")).toBe(true);
    expect(isBlockedIp("64:ff9b::169.254.169.254")).toBe(true);
    expect(isBlockedIp("2002:7f00:1::")).toBe(true);
    expect(isBlockedIp("::127.0.0.1")).toBe(true);
    expect(isBlockedIp("100::1")).toBe(true);
    // Public IPv6 remains allowed
    expect(isBlockedIp("2606:4700:4700::1111")).toBe(false);
  });

  it("blocks hidden dotfile downloads inside MOUNTED_DIR while allowing normal files", () => {
    expect(() => resolveMountedPath(".env")).toThrow(/dotfile|traversal/i);
    expect(() => resolveMountedPath(".git/config")).toThrow(/dotfile|traversal/i);
    const ok = resolveMountedPath("safe.txt");
    expect(ok.normalizedRel).toBe("safe.txt");
  });

  it("strips javascript: and non-http(s) links from RSS/Atom/JSON feeds", () => {
    const rssXml = `<?xml version="1.0"?><rss version="2.0"><channel><title>T</title><link>javascript:alert(1)</link><item><title>Bad</title><link>javascript:alert(2)</link><description>hi</description></item></channel></rss>`;
    const parsed = parseFeedDocument(rssXml, "https://example.com/feed.xml");
    expect(parsed.siteUrl).toBe("");
    expect(parsed.items[0]?.url).toBe("");
  });

  it("preserves auth failure lockouts and long-window buckets independently in RateLimiter", () => {
    const rl = new RateLimiter();
    for (let i = 0; i < 5; i++) {
      rl.recordAuthFailure("login:acct:test@example.com");
    }
    const locked = rl.check("login:acct:test@example.com", 10, 60_000);
    expect(locked.allowed).toBe(false);
    expect(locked.retryAfterSec).toBeGreaterThanOrEqual(25);
  });
});
