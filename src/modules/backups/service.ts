import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { closeDb, getSqlite } from "../../db/index";
import { runMigrations } from "../../db/migrate";
import { getConfig } from "../../lib/config";
import { resolveSafePath } from "../../lib/storage";

export interface BackupEntry {
  id: string;
  filename: string;
  sizeBytes: number;
  createdAt: number;
}

function walkDir(rootDir: string, currentDir = rootDir): string[] {
  if (!fs.existsSync(currentDir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkDir(rootDir, full));
    } else if (entry.isFile()) {
      results.push(path.relative(rootDir, full).replace(/\\/g, "/"));
    }
  }
  return results;
}

/**
 * Creates a consistent snapshot archive in DATA_DIR/backups/ containing:
 * - workgrid.db (taken via SQLite online .backup() API — zero locking)
 * - blobs/... (all local blobs)
 * - manifest.json (timestamp + file list)
 */
export async function createFullBackup(): Promise<BackupEntry> {
  const { backupsDir, blobsDir } = getConfig();
  fs.mkdirSync(backupsDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `workgrid-backup-${stamp}.zip`;
  const tempDbPath = path.join(backupsDir, `.snapshot-${stamp}.db`);
  const zipPath = path.join(backupsDir, filename);

  const sqlite = getSqlite();
  await sqlite.backup(tempDbPath);

  try {
    const zip = new JSZip();
    const dbBytes = await fs.promises.readFile(tempDbPath);
    zip.file("workgrid.db", dbBytes);

    const blobRelPaths = walkDir(blobsDir);
    for (const rel of blobRelPaths) {
      const data = await fs.promises.readFile(path.join(blobsDir, rel));
      zip.file(`blobs/${rel}`, data);
    }

    zip.file(
      "manifest.json",
      JSON.stringify(
        {
          version: 1,
          createdAt: Date.now(),
          blobCount: blobRelPaths.length,
        },
        null,
        2,
      ),
    );

    const archiveBuf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    await fs.promises.writeFile(zipPath, archiveBuf);

    return {
      id: filename,
      filename,
      sizeBytes: archiveBuf.length,
      createdAt: Date.now(),
    };
  } finally {
    await fs.promises.rm(tempDbPath, { force: true });
  }
}

export function listBackups(): BackupEntry[] {
  const { backupsDir } = getConfig();
  if (!fs.existsSync(backupsDir)) return [];

  const entries: BackupEntry[] = [];
  for (const name of fs.readdirSync(backupsDir)) {
    if (!name.startsWith("workgrid-backup-") || !name.endsWith(".zip")) continue;
    const full = path.join(backupsDir, name);
    const st = fs.statSync(full);
    if (!st.isFile()) continue;
    entries.push({
      id: name,
      filename: name,
      sizeBytes: st.size,
      createdAt: Math.floor(st.mtimeMs),
    });
  }

  entries.sort((a, b) => b.createdAt - a.createdAt);
  return entries;
}

export function getBackupFilePath(backupId: string): string {
  if (!/^workgrid-backup-[a-zA-Z0-9._-]+\.zip$/.test(backupId)) {
    throw new Error("Invalid backup ID");
  }
  const { backupsDir } = getConfig();
  return resolveSafePath(backupsDir, backupId);
}

/**
 * Restores a backup archive (SQLite DB + blobs) safely:
 * 1. Validates archive contains workgrid.db.
 * 2. Closes active SQLite connection & removes WAL/SHM files.
 * 3. Replaces workgrid.db and restores all blobs/ entries with safe path containment.
 * 4. Re-runs forward-only migrations to verify DB integrity.
 */
export async function restoreFromBackup(backupId: string): Promise<{ restoredBlobs: number }> {
  const zipPath = getBackupFilePath(backupId);
  if (!fs.existsSync(zipPath)) {
    throw new Error("Backup file not found");
  }

  const archiveBuf = await fs.promises.readFile(zipPath);
  const zip = await JSZip.loadAsync(archiveBuf);
  const dbEntry = zip.file("workgrid.db");
  if (!dbEntry) {
    throw new Error("Backup archive is missing workgrid.db");
  }

  const dbBytes = await dbEntry.async("nodebuffer");
  const { dbPath, blobsDir } = getConfig();

  // Pre-validate all blob entry paths and enforce a cumulative size cap BEFORE modifying disk/DB
  const MAX_RESTORE_BYTES = 1024 * 1024 * 1024; // 1 GiB cap
  const validatedBlobs: Array<{ dest: string; entry: JSZip.JSZipObject }> = [];
  let totalDecompressed = dbBytes.length;

  for (const [entryName, entry] of Object.entries(zip.files)) {
    if (entry.dir || !entryName.startsWith("blobs/")) continue;
    const relKey = entryName.slice("blobs/".length);
    if (!relKey) continue;
    const dest = resolveSafePath(blobsDir, relKey);
    validatedBlobs.push({ dest, entry });
  }

  // Extract blob buffers into a staging map? Validate sizes before closing DB
  const stagedBlobs: Array<{ dest: string; data: Buffer }> = [];
  for (const item of validatedBlobs) {
    const buf = await item.entry.async("nodebuffer");
    totalDecompressed += buf.length;
    if (totalDecompressed > MAX_RESTORE_BYTES) {
      throw new Error("Backup archive exceeds maximum allowed restore size");
    }
    stagedBlobs.push({ dest: item.dest, data: buf });
  }

  // Close current SQLite connection before replacing DB file
  closeDb();

  await fs.promises.rm(`${dbPath}-wal`, { force: true });
  await fs.promises.rm(`${dbPath}-shm`, { force: true });
  await fs.promises.mkdir(path.dirname(dbPath), { recursive: true });
  await fs.promises.writeFile(dbPath, dbBytes);

  // Restore validated blobs
  let restoredBlobs = 0;
  for (const item of stagedBlobs) {
    await fs.promises.mkdir(path.dirname(item.dest), { recursive: true });
    await fs.promises.writeFile(item.dest, item.data);
    restoredBlobs += 1;
  }

  // Re-open DB and verify migrations
  await runMigrations();
  return { restoredBlobs };
}
