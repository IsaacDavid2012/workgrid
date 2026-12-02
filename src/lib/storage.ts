import fs from "node:fs";
import path from "node:path";
import { getConfig } from "./config";

export interface StorageAdapter {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
}

/**
 * Safely resolves a relative key inside rootDir, rejecting path traversal,
 * null bytes, and symlinks escaping rootDir.
 */
export function resolveSafePath(rootDir: string, relativeKey: string): string {
  if (!relativeKey || relativeKey.includes("\0")) {
    throw new Error("Invalid storage key");
  }
  const normalized = path.posix.normalize(relativeKey.replace(/\\/g, "/"));
  if (normalized.startsWith("/") || normalized.startsWith("..") || normalized.includes("/../")) {
    throw new Error("Path traversal detected in storage key");
  }

  fs.mkdirSync(rootDir, { recursive: true });
  const realRoot = fs.realpathSync(rootDir);
  const candidate = path.resolve(realRoot, normalized);
  if (candidate !== realRoot && !candidate.startsWith(realRoot + path.sep)) {
    throw new Error("Resolved path escapes storage root");
  }

  // If parent exists, verify realpath doesn't escape via symlink
  const parentDir = path.dirname(candidate);
  if (fs.existsSync(parentDir)) {
    const realParent = fs.realpathSync(parentDir);
    if (realParent !== realRoot && !realParent.startsWith(realRoot + path.sep)) {
      throw new Error("Symlink escapes storage root");
    }
  }
  return candidate;
}

class LocalBlobStorage implements StorageAdapter {
  private get root(): string {
    return getConfig().blobsDir;
  }

  async put(key: string, data: Buffer): Promise<void> {
    const fullPath = resolveSafePath(this.root, key);
    await fs.promises.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.promises.writeFile(fullPath, data);
  }

  async get(key: string): Promise<Buffer | null> {
    const fullPath = resolveSafePath(this.root, key);
    try {
      return await fs.promises.readFile(fullPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    const fullPath = resolveSafePath(this.root, key);
    try {
      await fs.promises.unlink(fullPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
  }

  async exists(key: string): Promise<boolean> {
    const fullPath = resolveSafePath(this.root, key);
    try {
      await fs.promises.access(fullPath);
      return true;
    } catch {
      return false;
    }
  }
}

export const blobStorage: StorageAdapter = new LocalBlobStorage();
