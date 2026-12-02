import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as OTPAuth from "otpauth";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetConfigForTests } from "@/lib/config";
import { closeDb, getDb, getSqlite } from "@/db/index";
import { runMigrations } from "@/db/migrate";
import { rateLimiter } from "@/lib/rate-limit";
import { getClientIp, getSecurityHeaders, verifyCsrfOrigin } from "@/lib/http";
import { validateAccentColor } from "@/lib/color";
import { resolveSafePath } from "@/lib/storage";
import { ensureBrandingInitialized, saveBrandingAsset } from "@/modules/branding/service";
import { buildWebManifest } from "@/modules/branding/manifest";
import { enqueueJob } from "@/modules/jobs/queue";
import { backgroundWorker, registerJobHandler } from "@/modules/jobs/worker";
import { sessions } from "@/db/schema";
import { eq } from "drizzle-orm";

import { GET as getSetupStatus } from "@/app/api/v1/setup/status/route";
import { POST as completeSetup } from "@/app/api/v1/setup/complete/route";
import { POST as loginRoute } from "@/app/api/v1/auth/login/route";
import { GET as meRoute } from "@/app/api/v1/auth/me/route";
import { POST as stepUpRoute } from "@/app/api/v1/auth/step-up/route";
import { POST as changePasswordRoute } from "@/app/api/v1/auth/password/route";
import { POST as totpSetupRoute } from "@/app/api/v1/auth/totp/setup/route";
import { POST as totpVerifyRoute } from "@/app/api/v1/auth/totp/verify/route";
import { GET as listApiKeysRoute, POST as createApiKeyRoute } from "@/app/api/v1/api-keys/route";
import { PATCH as patchBrandingRoute } from "@/app/api/v1/admin/branding/route";
import { GET as healthRoute } from "@/app/api/health/route";

const ORIGIN = "http://localhost:3000";
let tmpDir: string;

function extractCookie(res: Response): string {
  const setCookie = res.headers.get("set-cookie");
  if (!setCookie) throw new Error("Expected Set-Cookie header");
  return setCookie.split(";")[0]!;
}

function makeReq(
  urlPath: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
    bearer?: string;
    origin?: string | null;
    headers?: Record<string, string>;
  } = {},
): Request {
  const headers = new Headers(options.headers);
  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.bearer) headers.set("authorization", `Bearer ${options.bearer}`);
  if (options.origin !== null) {
    headers.set("origin", options.origin ?? ORIGIN);
  }
  return new Request(`${ORIGIN}${urlPath}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "workgrid-test-"));
  process.env.DATA_DIR = tmpDir;
  process.env.APP_URL = ORIGIN;
  process.env.ENCRYPTION_KEY = "a".repeat(64);
  process.env.TRUST_PROXY = "0";
  resetConfigForTests();
  await runMigrations();
  ensureBrandingInitialized();
});

beforeEach(() => {
  rateLimiter.clear();
});

afterAll(() => {
  backgroundWorker.stop();
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("Phase 0: Foundation, Auth, CSRF, Rate Limiting, Branding & Setup", () => {
  let adminCookie = "";
  const adminEmail = "admin@workgrid.local";
  const initialPassword = "SuperSecurePassword!2026";
  const updatedPassword = "EvenStrongerPassword!2026";

  it("enforces SQLite WAL mode, foreign keys ON, and passes healthcheck", async () => {
    const sqlite = getSqlite();
    const journalMode = sqlite.pragma("journal_mode", { simple: true });
    const fk = sqlite.pragma("foreign_keys", { simple: true });
    expect(String(journalMode).toLowerCase()).toBe("wal");
    expect(fk).toBe(1);

    const res = healthRoute();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe("ok");
    expect(data.db).toBe("ok");
  });

  it("blocks CSRF on mutating requests when Origin is missing or mismatched", () => {
    const missing = verifyCsrfOrigin(
      new Request(`${ORIGIN}/api/v1/auth/login`, { method: "POST" }),
    );
    expect(missing.ok).toBe(false);

    const evil = verifyCsrfOrigin(
      new Request(`${ORIGIN}/api/v1/auth/login`, {
        method: "POST",
        headers: { origin: "https://evil.example" },
      }),
    );
    expect(evil.ok).toBe(false);

    const valid = verifyCsrfOrigin(
      new Request(`${ORIGIN}/api/v1/auth/login`, {
        method: "POST",
        headers: { origin: ORIGIN },
      }),
    );
    expect(valid.ok).toBe(true);
  });

  it("respects TRUST_PROXY when extracting client IP", () => {
    process.env.TRUST_PROXY = "0";
    resetConfigForTests();
    const req = new Request(`${ORIGIN}/api/v1/auth/login`, {
      headers: { "x-forwarded-for": "203.0.113.55", "x-workgrid-remote-ip": "10.0.0.2" },
    });
    expect(getClientIp(req)).toBe("10.0.0.2");

    process.env.TRUST_PROXY = "1";
    resetConfigForTests();
    expect(getClientIp(req)).toBe("203.0.113.55");

    process.env.TRUST_PROXY = "0";
    resetConfigForTests();
  });

  it("sets hardened security headers including CSP and HSTS on HTTPS", () => {
    const h = getSecurityHeaders(true);
    expect(h["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["Strict-Transport-Security"]).toContain("max-age=");
  });

  it("prevents path traversal in blob storage", () => {
    expect(() => resolveSafePath(path.join(tmpDir, "blobs"), "../workgrid.db")).toThrow();
    expect(() => resolveSafePath(path.join(tmpDir, "blobs"), "foo\0bar")).toThrow();
  });

  it("completes /setup first-run wizard once and rejects duplicate setup", async () => {
    const statusBefore = await getSetupStatus().json();
    expect(statusBefore.needsSetup).toBe(true);

    // Rejects missing CSRF Origin
    const csrfBlocked = await completeSetup(
      makeReq("/api/v1/setup/complete", {
        method: "POST",
        origin: null,
        body: { email: adminEmail, displayName: "Admin", password: initialPassword },
      }),
    );
    expect(csrfBlocked.status).toBe(403);

    // Rejects short password (< 10 chars)
    const weakPw = await completeSetup(
      makeReq("/api/v1/setup/complete", {
        method: "POST",
        body: { email: adminEmail, displayName: "Admin", password: "short" },
      }),
    );
    expect(weakPw.status).toBe(400);

    // Succeeds with valid input + custom branding
    const okRes = await completeSetup(
      makeReq("/api/v1/setup/complete", {
        method: "POST",
        body: {
          email: adminEmail,
          displayName: "Admin User",
          password: initialPassword,
          branding: {
            appName: "AcmeGrid",
            tagline: "Private studio workspace",
            accentColor: "#0f766e",
          },
        },
      }),
    );
    expect(okRes.status).toBe(201);
    adminCookie = extractCookie(okRes);

    const statusAfter = await getSetupStatus().json();
    expect(statusAfter.needsSetup).toBe(false);
    expect(statusAfter.branding.appName).toBe("AcmeGrid");

    // Second setup attempt must fail with 409 Conflict
    const dupRes = await completeSetup(
      makeReq("/api/v1/setup/complete", {
        method: "POST",
        body: { email: "other@workgrid.local", displayName: "Other", password: initialPassword },
      }),
    );
    expect(dupRes.status).toBe(409);
  });

  it("enforces rate limiting on login endpoint", async () => {
    for (let i = 0; i < 10; i++) {
      const res = await loginRoute(
        makeReq("/api/v1/auth/login", {
          method: "POST",
          body: { email: adminEmail, password: "wrong-password-123" },
        }),
      );
      expect([401, 429]).toContain(res.status);
    }

    const blocked = await loginRoute(
      makeReq("/api/v1/auth/login", {
        method: "POST",
        body: { email: adminEmail, password: initialPassword },
      }),
    );
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
  });

  it("supports TOTP 2FA setup, login challenge, and single-use recovery codes", async () => {
    // Setup TOTP (session is step-up fresh from /setup)
    const setupRes = await totpSetupRoute(
      makeReq("/api/v1/auth/totp/setup", { method: "POST", cookie: adminCookie }),
    );
    expect(setupRes.status).toBe(200);
    const { secretBase32, qrCodeDataUrl } = await setupRes.json();
    expect(secretBase32).toBeTruthy();
    expect(qrCodeDataUrl).toMatch(/^data:image\/png;base64,/);

    // Generate valid TOTP code and enable
    const totp = new OTPAuth.TOTP({
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(secretBase32),
    });
    const verifyRes = await totpVerifyRoute(
      makeReq("/api/v1/auth/totp/verify", {
        method: "POST",
        cookie: adminCookie,
        body: { code: totp.generate() },
      }),
    );
    expect(verifyRes.status).toBe(200);
    const { recoveryCodes } = await verifyRes.json();
    expect(recoveryCodes).toHaveLength(10);

    // Login without TOTP returns TOTP_REQUIRED
    const noTotpRes = await loginRoute(
      makeReq("/api/v1/auth/login", {
        method: "POST",
        body: { email: adminEmail, password: initialPassword },
      }),
    );
    expect(noTotpRes.status).toBe(401);
    const noTotpBody = await noTotpRes.json();
    expect(noTotpBody.error.code).toBe("TOTP_REQUIRED");

    // Login with recovery code succeeds once and cannot be reused
    const recCode = recoveryCodes[0] as string;
    const recOk = await loginRoute(
      makeReq("/api/v1/auth/login", {
        method: "POST",
        body: { email: adminEmail, password: initialPassword, totpCode: recCode },
      }),
    );
    expect(recOk.status).toBe(200);

    const recReuse = await loginRoute(
      makeReq("/api/v1/auth/login", {
        method: "POST",
        body: { email: adminEmail, password: initialPassword, totpCode: recCode },
      }),
    );
    expect(recReuse.status).toBe(401);
  });

  it("supports scoped Bearer API keys and enforces admin scope", async () => {
    // Create non-admin scoped key
    const res = await createApiKeyRoute(
      makeReq("/api/v1/api-keys", {
        method: "POST",
        cookie: adminCookie,
        body: { name: "Mail Reader", scopes: ["mail:read"] },
      }),
    );
    expect(res.status).toBe(201);
    const { secretKey } = await res.json();
    expect(secretKey.startsWith("wg_")).toBe(true);

    // Bearer key works on /auth/me without CSRF Origin
    const meRes = meRoute(makeReq("/api/v1/auth/me", { bearer: secretKey, origin: null }));
    expect(meRes.status).toBe(200);

    // Non-admin key is forbidden from admin branding route
    const forbidden = await patchBrandingRoute(
      makeReq("/api/v1/admin/branding", {
        method: "PATCH",
        bearer: secretKey,
        origin: null,
        body: { appName: "Hacked" },
      }),
    );
    expect(forbidden.status).toBe(403);

    // Admin-scoped key succeeds on admin branding route
    const adminKeyRes = await createApiKeyRoute(
      makeReq("/api/v1/api-keys", {
        method: "POST",
        cookie: adminCookie,
        body: { name: "Admin CLI", scopes: ["admin"] },
      }),
    );
    expect(adminKeyRes.status).toBe(201);
    const { secretKey: adminSecret } = await adminKeyRes.json();

    const patchOk = await patchBrandingRoute(
      makeReq("/api/v1/admin/branding", {
        method: "PATCH",
        bearer: adminSecret,
        origin: null,
        body: { appName: "StudioGrid" },
      }),
    );
    expect(patchOk.status).toBe(200);
  });

  it("enforces step-up auth for password changes and revokes API keys on change", async () => {
    // Expire step-up window in DB for current session
    const db = getDb();
    db.update(sessions).set({ lastVerifiedAt: Date.now() - 10 * 60_000 }).run();

    const blocked = await changePasswordRoute(
      makeReq("/api/v1/auth/password", {
        method: "POST",
        cookie: adminCookie,
        body: { newPassword: updatedPassword },
      }),
    );
    expect(blocked.status).toBe(403);
    expect((await blocked.json()).error.code).toBe("STEP_UP_REQUIRED");

    // Re-verify password via step-up
    const stepUpRes = await stepUpRoute(
      makeReq("/api/v1/auth/step-up", {
        method: "POST",
        cookie: adminCookie,
        body: { password: initialPassword },
      }),
    );
    expect(stepUpRes.status).toBe(200);

    // Now password change succeeds
    const changed = await changePasswordRoute(
      makeReq("/api/v1/auth/password", {
        method: "POST",
        cookie: adminCookie,
        body: { newPassword: updatedPassword },
      }),
    );
    expect(changed.status).toBe(200);

    // All previous API keys should now be revoked
    const keysRes = listApiKeysRoute(makeReq("/api/v1/api-keys", { cookie: adminCookie }));
    const { items } = await keysRes.json();
    expect(items.every((k: { revokedAt: number | null }) => k.revokedAt !== null)).toBe(true);
  });

  it("validates branding contrast, generates PWA icons with sharp, and updates manifest", async () => {
    expect(validateAccentColor("#2563eb").valid).toBe(true);
    expect(validateAccentColor("#787878").valid).toBe(false); // Fails WCAG AA 4.5:1 against both white & dark
    expect(validateAccentColor("not-a-color").valid).toBe(false);

    // Generate a tiny 64x64 PNG and upload as app icon
    const png = await sharp({
      create: { width: 64, height: 64, channels: 4, background: { r: 37, g: 99, b: 235, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const updated = await saveBrandingAsset("icon", png);
    expect(updated.hasIcon).toBe(true);

    const manifest = buildWebManifest();
    expect(manifest.name).toBe("StudioGrid");
    expect(manifest.icons.some((i) => i.sizes === "192x192")).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === "512x512")).toBe(true);
  });

  it("executes persistent background jobs via worker", async () => {
    let handledValue = "";
    registerJobHandler("test.echo", async (payload) => {
      handledValue = String(payload.msg);
    });

    const job = enqueueJob("test.echo", { msg: "hello-workgrid" });
    backgroundWorker.start();
    await backgroundWorker.tick();
    expect(handledValue).toBe("hello-workgrid");

    const db = getDb();
    const row = db
      .select()
      .from((await import("@/db/schema")).backgroundJobs)
      .where(eq((await import("@/db/schema")).backgroundJobs.id, job.id))
      .get();
    expect(row?.status).toBe("done");
  });
});
