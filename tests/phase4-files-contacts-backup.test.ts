import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetConfigForTests } from "@/lib/config";
import { closeDb, getDb } from "@/db/index";
import { runMigrations } from "@/db/migrate";
import { driveItems, routingRules } from "@/db/schema";
import { rateLimiter } from "@/lib/rate-limit";
import { blobStorage } from "@/lib/storage";
import { ensureBrandingInitialized } from "@/modules/branding/service";
import { appendUploadChunk, configureDriveShare } from "@/modules/files/drive";
import { listMountedDirectory, readMountedFile, resolveMountedPath } from "@/modules/files/mounted";
import {
  importContactsForUser,
  parseGoogleContactsCsv,
  parseVcard,
  serializeVcard,
  setContactBlocked,
} from "@/modules/contacts/service";
import { createFullBackup, restoreFromBackup } from "@/modules/backups/service";

import { POST as completeSetup } from "@/app/api/v1/setup/complete/route";
import { POST as createDomain } from "@/app/api/v1/domains/route";
import { POST as createMailbox } from "@/app/api/v1/mailboxes/route";
import { GET as publicShareMeta, POST as publicShareDownload } from "@/app/api/v1/public/share/[token]/route";

const ORIGIN = "http://localhost:3000";
let tmpDir: string;
let mountedDir: string;
let outsideSecretFile: string;

function extractCookie(res: Response): string {
  const setCookie = res.headers.get("set-cookie");
  if (!setCookie) throw new Error("Expected Set-Cookie header");
  return setCookie.split(";")[0]!;
}

function makeReq(
  urlPath: string,
  options: { method?: string; body?: unknown; cookie?: string } = {},
): Request {
  const headers = new Headers({ origin: ORIGIN });
  if (options.body !== undefined) headers.set("content-type", "application/json");
  if (options.cookie) headers.set("cookie", options.cookie);
  return new Request(`${ORIGIN}${urlPath}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "workgrid-p4-data-"));
  mountedDir = fs.mkdtempSync(path.join(os.tmpdir(), "workgrid-p4-mounted-"));
  outsideSecretFile = path.join(os.tmpdir(), `wg-outside-${Date.now()}.txt`);
  fs.writeFileSync(outsideSecretFile, "TOP-SECRET-OUTSIDE-ROOT");

  // Populate MOUNTED_DIR with a safe file + an evil symlink pointing outside root
  fs.writeFileSync(path.join(mountedDir, "report.txt"), "Quarterly Project Report");
  fs.symlinkSync(outsideSecretFile, path.join(mountedDir, "escape-link.txt"));

  process.env.DATA_DIR = tmpDir;
  process.env.MOUNTED_DIR = mountedDir;
  process.env.MOUNTED_DIR_MODE = "ro";
  process.env.APP_URL = ORIGIN;
  process.env.ENCRYPTION_KEY = "e".repeat(64);
  resetConfigForTests();
  await runMigrations();
  ensureBrandingInitialized();
});

beforeEach(() => {
  rateLimiter.clear();
});

afterAll(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.rmSync(mountedDir, { recursive: true, force: true });
  fs.rmSync(outsideSecretFile, { force: true });
});

describe("Phase 4: Files, MOUNTED_DIR Traversal Protection, Contacts & Backup/Restore", () => {
  let adminCookie = "";
  let userId = "";
  let uploadedItemId = "";

  it("sets up user, domain & mailbox, and verifies chunked upload + password-protected share link", async () => {
    const setupRes = await completeSetup(
      makeReq("/api/v1/setup/complete", {
        method: "POST",
        body: {
          email: "drive@workgrid.test",
          displayName: "Drive Owner",
          password: "DrivePassword!2026",
        },
      }),
    );
    expect(setupRes.status).toBe(201);
    adminCookie = extractCookie(setupRes);
    userId = (await setupRes.json()).user.id;

    // Upload file in 2 resumable chunks
    const part1 = await appendUploadChunk({
      userId,
      uploadId: "test_upload_1",
      chunkIndex: 0,
      totalChunks: 2,
      filename: "hello.txt",
      contentType: "text/plain",
      parentId: null,
      chunk: Buffer.from("Hello "),
    });
    expect(part1.complete).toBe(false);

    const part2 = await appendUploadChunk({
      userId,
      uploadId: "test_upload_1",
      chunkIndex: 1,
      totalChunks: 2,
      filename: "hello.txt",
      contentType: "text/plain",
      parentId: null,
      chunk: Buffer.from("WorkGrid Drive!"),
    });
    expect(part2.complete).toBe(true);
    expect(part2.item?.sizeBytes).toBe(21);
    uploadedItemId = part2.item!.id;

    // Configure Argon2id password-protected share link
    const share = await configureDriveShare({
      userId,
      itemId: uploadedItemId,
      password: "ShareSecret99",
      expiresInDays: 7,
    });
    expect(share.hasPassword).toBe(true);

    // Public metadata indicates password required
    const metaRes = await publicShareMeta(
      new Request(`${ORIGIN}/api/v1/public/share/${share.shareToken}`),
      { params: Promise.resolve({ token: share.shareToken }) },
    );
    expect((await metaRes.json()).requiresPassword).toBe(true);

    // Wrong password rejected (401)
    const badRes = await publicShareDownload(
      makeReq(`/api/v1/public/share/${share.shareToken}`, {
        method: "POST",
        body: { password: "wrong" },
      }),
      { params: Promise.resolve({ token: share.shareToken }) },
    );
    expect(badRes.status).toBe(401);

    // Correct password returns exact file content
    const goodRes = await publicShareDownload(
      makeReq(`/api/v1/public/share/${share.shareToken}`, {
        method: "POST",
        body: { password: "ShareSecret99" },
      }),
      { params: Promise.resolve({ token: share.shareToken }) },
    );
    expect(goodRes.status).toBe(200);
    expect(await goodRes.text()).toBe("Hello WorkGrid Drive!");
  });

  it("blocks path traversal and symlink escapes on MOUNTED_DIR while reading valid files", () => {
    expect(() => resolveMountedPath("../etc/passwd")).toThrow(/traversal/i);
    expect(() => resolveMountedPath("report.txt\0.jpg")).toThrow(/null/i);
    expect(() => resolveMountedPath("escape-link.txt")).toThrow(/Symlink escapes/i);

    const listing = listMountedDirectory("");
    expect(listing.enabled).toBe(true);
    // Escaping symlink must NOT appear in listing
    expect(listing.items.some((i) => i.name === "escape-link.txt")).toBe(false);
    expect(listing.items.some((i) => i.name === "report.txt")).toBe(true);

    const file = readMountedFile("report.txt");
    expect(file.buffer.toString("utf8")).toBe("Quarterly Project Report");
  });

  it("imports vCard & Google CSV contacts and creates mailbox reject rule when blocking sender", async () => {
    // Create domain & mailbox so block-sender creates a mailbox reject rule
    const domRes = await createDomain(
      makeReq("/api/v1/domains", {
        method: "POST",
        cookie: adminCookie,
        body: { hostname: "contacts.test" },
      }),
    );
    const domainId = (await domRes.json()).domain.id;
    await createMailbox(
      makeReq("/api/v1/mailboxes", {
        method: "POST",
        cookie: adminCookie,
        body: { domainId, localPart: "me", displayName: "Me" },
      }),
    );

    const vcf = `BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Jane Doe\r\nEMAIL:jane@partner.test\r\nORG:Acme\r\nEND:VCARD`;
    const csv = `Name,E-mail 1 - Value,Organization 1 - Name\nSpammer Guy,spammer@bad.test,Evil Corp`;

    const r1 = importContactsForUser(userId, parseVcard(vcf));
    const r2 = importContactsForUser(userId, parseGoogleContactsCsv(csv));
    expect(r1.imported).toBe(1);
    expect(r2.imported).toBe(1);

    const db = getDb();
    const spammer = db
      .select()
      .from((await import("@/db/schema")).contacts)
      .where(eq((await import("@/db/schema")).contacts.email, "spammer@bad.test"))
      .get()!;

    expect(setContactBlocked(userId, spammer.id, true)).toBe(true);

    const rules = db
      .select()
      .from(routingRules)
      .where(eq(routingRules.matchValue, "spammer@bad.test"))
      .all();
    expect(rules).toHaveLength(1);
    expect(rules[0]!.action).toBe("reject");

    // Export vCard round-trip
    const exported = serializeVcard([spammer]);
    expect(exported).toContain("EMAIL;TYPE=INTERNET:spammer@bad.test");
  });

  it("passes full backup -> wipe -> restore round-trip for SQLite DB and blobs", async () => {
    const backup = await createFullBackup();
    expect(backup.sizeBytes).toBeGreaterThan(0);

    // Wipe the Drive item row AND its blob on disk
    const db = getDb();
    const before = db.select().from(driveItems).where(eq(driveItems.id, uploadedItemId)).get()!;
    expect(before.blobKey).toBeTruthy();

    db.delete(driveItems).where(eq(driveItems.id, uploadedItemId)).run();
    await blobStorage.delete(before.blobKey!);
    expect(await blobStorage.exists(before.blobKey!)).toBe(false);

    // Restore from backup archive
    const res = await restoreFromBackup(backup.id);
    expect(res.restoredBlobs).toBeGreaterThanOrEqual(1);

    // Verify DB row and blob bytes are 100% restored
    const restoredDb = getDb();
    const restoredItem = restoredDb
      .select()
      .from(driveItems)
      .where(eq(driveItems.id, uploadedItemId))
      .get();
    expect(restoredItem?.name).toBe("hello.txt");

    const restoredBytes = await blobStorage.get(before.blobKey!);
    expect(restoredBytes?.toString("utf8")).toBe("Hello WorkGrid Drive!");
  });
});
