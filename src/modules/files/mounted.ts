import fs from "node:fs";
import path from "node:path";
import { getConfig } from "../../lib/config";

export interface MountedEntry {
  name: string;
  relativePath: string;
  kind: "file" | "folder";
  sizeBytes: number;
  modifiedAt: number;
}

/**
 * Resolves a user-supplied relative path inside MOUNTED_DIR using fs.realpathSync.
 * Strictly rejects `..`, null bytes, and symlinks pointing outside MOUNTED_DIR.
 */
export function resolveMountedPath(relativePath: string): {
  rootReal: string;
  fullReal: string;
  normalizedRel: string;
} {
  const { mountedDir } = getConfig().files;
  if (!mountedDir) {
    throw new Error("MOUNTED_DIR is not configured");
  }
  if (!fs.existsSync(mountedDir)) {
    throw new Error("MOUNTED_DIR does not exist on host");
  }
  if (relativePath.includes("\0")) {
    throw new Error("Invalid path (null byte)");
  }

  const cleaned = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
  const parts = cleaned.split("/").filter(Boolean);
  if (parts.some((p) => p === ".." || p === "." || p.startsWith("."))) {
    throw new Error("Path traversal or hidden dotfile access denied");
  }

  const rootReal = fs.realpathSync(mountedDir);
  const candidate = path.resolve(rootReal, ...parts);
  if (candidate !== rootReal && !candidate.startsWith(rootReal + path.sep)) {
    throw new Error("Path escapes MOUNTED_DIR");
  }

  if (!fs.existsSync(candidate)) {
    throw new Error("Mounted path not found");
  }

  // Canonicalize symlink target and verify containment inside rootReal
  const fullReal = fs.realpathSync(candidate);
  if (fullReal !== rootReal && !fullReal.startsWith(rootReal + path.sep)) {
    throw new Error("Symlink escapes MOUNTED_DIR");
  }

  return {
    rootReal,
    fullReal,
    normalizedRel: parts.join("/"),
  };
}

export function listMountedDirectory(relativePath = ""): {
  enabled: boolean;
  mode: "ro" | "rw";
  currentPath: string;
  items: MountedEntry[];
} {
  const { mountedDir, mountedDirMode } = getConfig().files;
  if (!mountedDir || !fs.existsSync(mountedDir)) {
    return { enabled: false, mode: mountedDirMode, currentPath: "", items: [] };
  }

  const { rootReal, fullReal, normalizedRel } = resolveMountedPath(relativePath);
  const stat = fs.statSync(fullReal);
  if (!stat.isDirectory()) {
    throw new Error("Target path is not a directory");
  }

  const entries = fs.readdirSync(fullReal, { withFileTypes: true });
  const items: MountedEntry[] = [];

  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const childPath = path.join(fullReal, entry.name);
    try {
      const childReal = fs.realpathSync(childPath);
      if (childReal !== rootReal && !childReal.startsWith(rootReal + path.sep)) {
        continue; // Skip symlinks escaping root
      }
      const st = fs.statSync(childReal);
      items.push({
        name: entry.name,
        relativePath: normalizedRel ? `${normalizedRel}/${entry.name}` : entry.name,
        kind: st.isDirectory() ? "folder" : "file",
        sizeBytes: st.isDirectory() ? 0 : st.size,
        modifiedAt: Math.floor(st.mtimeMs),
      });
    } catch {
      // Skip unreadable/broken symlinks
    }
  }

  items.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return {
    enabled: true,
    mode: mountedDirMode,
    currentPath: normalizedRel,
    items,
  };
}

export function readMountedFile(relativePath: string, maxBytes = 40 * 1024 * 1024): {
  filename: string;
  sizeBytes: number;
  buffer: Buffer;
} {
  const { fullReal } = resolveMountedPath(relativePath);
  const st = fs.statSync(fullReal);
  if (!st.isFile()) {
    throw new Error("Target path is not a file");
  }
  if (st.size > maxBytes) {
    throw new Error(`File exceeds maximum allowed size (${maxBytes} bytes)`);
  }
  return {
    filename: path.basename(fullReal),
    sizeBytes: st.size,
    buffer: fs.readFileSync(fullReal),
  };
}
