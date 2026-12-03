import fs from "node:fs";
import path from "node:path";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb } from "../../db/index";
import { driveItems, mailboxes, messageAttachments, messages, type DriveItemRow } from "../../db/schema";
import { getConfig } from "../../lib/config";
import { randomToken } from "../../lib/crypto";
import { newId } from "../../lib/id";
import { blobStorage, resolveSafePath } from "../../lib/storage";
import { hashPassword, verifyPassword } from "../auth/password";

export function getUserStorageUsage(userId: string): { usedBytes: number; quotaBytes: number } {
  const db = getDb();
  const row = db
    .select({ total: sql<number>`COALESCE(SUM(${driveItems.sizeBytes}), 0)` })
    .from(driveItems)
    .where(and(eq(driveItems.userId, userId), eq(driveItems.kind, "file")))
    .get();
  return {
    usedBytes: Number(row?.total ?? 0),
    quotaBytes: getConfig().files.userQuotaBytes,
  };
}

export function listDriveItems(params: {
  userId: string;
  parentId?: string | null;
  query?: string;
  trashed?: boolean;
}): DriveItemRow[] {
  const db = getDb();
  const all = db
    .select()
    .from(driveItems)
    .where(eq(driveItems.userId, params.userId))
    .orderBy(desc(driveItems.kind), desc(driveItems.updatedAt))
    .all();

  return all.filter((item) => {
    if (params.trashed) return item.trashedAt !== null;
    if (item.trashedAt !== null) return false;
    if (params.query && params.query.trim()) {
      return item.name.toLowerCase().includes(params.query.trim().toLowerCase());
    }
    if (params.parentId) return item.parentId === params.parentId;
    return item.parentId === null;
  });
}

export function listEmailAttachmentsVirtualView(userId: string) {
  const db = getDb();
  const userMbxs = db
    .select({ id: mailboxes.id })
    .from(mailboxes)
    .where(eq(mailboxes.ownerUserId, userId))
    .all();
  if (userMbxs.length === 0) return [];

  const rows = db
    .select({
      attachmentId: messageAttachments.id,
      messageId: messageAttachments.messageId,
      filename: messageAttachments.filename,
      contentType: messageAttachments.contentType,
      sizeBytes: messageAttachments.sizeBytes,
      subject: messages.subject,
      fromAddr: messages.fromAddr,
      createdAt: messages.createdAt,
    })
    .from(messageAttachments)
    .innerJoin(messages, eq(messageAttachments.messageId, messages.id))
    .where(
      inArray(
        messages.mailboxId,
        userMbxs.map((m) => m.id),
      ),
    )
    .orderBy(desc(messages.createdAt))
    .limit(100)
    .all();

  return rows;
}

/**
 * Handles chunked resumable uploads.
 * Client sends `uploadId`, `chunkIndex`, `totalChunks`, `filename`, `contentType`, `parentId`, and chunk bytes.
 * When the final chunk arrives, assembles the file into `/data/blobs/drive/<userId>/<itemId>` and creates the DB row.
 */
export async function appendUploadChunk(params: {
  userId: string;
  uploadId: string;
  chunkIndex: number;
  totalChunks: number;
  filename: string;
  contentType: string;
  parentId: string | null;
  chunk: Buffer;
}): Promise<{ complete: boolean; item?: DriveItemRow }> {
  const safeUploadId = params.uploadId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeUploadId || params.chunkIndex < 0 || params.totalChunks < 1 || params.chunkIndex >= params.totalChunks) {
    throw new Error("Invalid chunk parameters");
  }

  const { usedBytes, quotaBytes } = getUserStorageUsage(params.userId);
  if (usedBytes + params.chunk.length > quotaBytes) {
    throw new Error("Storage quota exceeded");
  }

  const stagingDir = resolveSafePath(
    getConfig().blobsDir,
    `drive-uploads/${params.userId}/${safeUploadId}`,
  );
  await fs.promises.mkdir(stagingDir, { recursive: true });
  const chunkPath = path.join(stagingDir, `chunk-${String(params.chunkIndex).padStart(6, "0")}`);
  await fs.promises.writeFile(chunkPath, params.chunk);

  // Check if all chunks exist
  const files = await fs.promises.readdir(stagingDir);
  if (files.length < params.totalChunks) {
    return { complete: false };
  }

  // Assemble in order
  const buffers: Buffer[] = [];
  let totalSize = 0;
  for (let i = 0; i < params.totalChunks; i++) {
    const p = path.join(stagingDir, `chunk-${String(i).padStart(6, "0")}`);
    if (!fs.existsSync(p)) return { complete: false };
    const b = await fs.promises.readFile(p);
    totalSize += b.length;
    buffers.push(b);
  }

  if (usedBytes + totalSize > quotaBytes) {
    await fs.promises.rm(stagingDir, { recursive: true, force: true });
    throw new Error("Storage quota exceeded");
  }

  const finalBuf = Buffer.concat(buffers);
  const itemId = newId("fil");
  const blobKey = `drive/${params.userId}/${itemId}`;
  await blobStorage.put(blobKey, finalBuf);
  await fs.promises.rm(stagingDir, { recursive: true, force: true });

  const now = Date.now();
  const row: DriveItemRow = {
    id: itemId,
    userId: params.userId,
    parentId: params.parentId,
    kind: "file",
    name: params.filename.slice(0, 255) || "upload.bin",
    contentType: params.contentType || "application/octet-stream",
    sizeBytes: finalBuf.length,
    blobKey,
    shareToken: null,
    sharePasswordHash: null,
    shareExpiresAt: null,
    trashedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  const db = getDb();
  db.insert(driveItems).values(row).run();
  return { complete: true, item: row };
}

export async function configureDriveShare(params: {
  userId: string;
  itemId: string;
  password?: string | null;
  expiresInDays?: number | null;
}): Promise<{ shareToken: string; shareUrl: string; hasPassword: boolean; shareExpiresAt: number | null }> {
  const db = getDb();
  const item = db
    .select()
    .from(driveItems)
    .where(and(eq(driveItems.id, params.itemId), eq(driveItems.userId, params.userId), isNull(driveItems.trashedAt)))
    .get();
  if (!item || item.kind !== "file") {
    throw new Error("File not found");
  }

  const shareToken = item.shareToken || randomToken(18);
  const sharePasswordHash = params.password
    ? await hashPassword(params.password)
    : params.password === null
      ? null
      : item.sharePasswordHash;
  const shareExpiresAt =
    params.expiresInDays && params.expiresInDays > 0
      ? Date.now() + params.expiresInDays * 24 * 60 * 60 * 1000
      : params.expiresInDays === null
        ? null
        : item.shareExpiresAt;

  db.update(driveItems)
    .set({ shareToken, sharePasswordHash, shareExpiresAt, updatedAt: Date.now() })
    .where(eq(driveItems.id, item.id))
    .run();

  return {
    shareToken,
    shareUrl: `${getConfig().appUrl}/s/${shareToken}`,
    hasPassword: Boolean(sharePasswordHash),
    shareExpiresAt,
  };
}

export async function verifyDriveShareAccess(
  token: string,
  password?: string,
): Promise<{ ok: true; item: DriveItemRow } | { ok: false; status: number; reason: string; needsPassword?: boolean }> {
  const db = getDb();
  const item = db
    .select()
    .from(driveItems)
    .where(and(eq(driveItems.shareToken, token), isNull(driveItems.trashedAt)))
    .get();
  if (!item || item.kind !== "file") {
    return { ok: false, status: 404, reason: "Shared file not found" };
  }
  if (item.shareExpiresAt && item.shareExpiresAt <= Date.now()) {
    return { ok: false, status: 410, reason: "Share link has expired" };
  }
  if (item.sharePasswordHash) {
    if (!password) {
      return { ok: false, status: 401, reason: "Password required", needsPassword: true };
    }
    const valid = await verifyPassword(item.sharePasswordHash, password);
    if (!valid) {
      return { ok: false, status: 401, reason: "Incorrect password", needsPassword: true };
    }
  }
  return { ok: true, item };
}
