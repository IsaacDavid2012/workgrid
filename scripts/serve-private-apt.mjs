#!/usr/bin/env node
/**
 * Private Locked APT Repository Server for WorkGrid.
 * Locks all APT downloads behind HTTP Basic Auth (username: workgrid, password: <token>)
 * so ONLY holders of the secret token can run `sudo apt install workgrid`.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APT_DIR = path.resolve(process.env.APT_DIR || path.join(__dirname, "../dist/apt"));
const HOST = process.env.APT_HOST || "127.0.0.1";
const PORT = Number(process.env.APT_PORT || 8787);
const TOKEN_FILE = path.join(APT_DIR, ".apt-token");

function loadOrCreateToken() {
  if (process.env.WG_APT_TOKEN?.trim()) {
    return process.env.WG_APT_TOKEN.trim();
  }
  fs.mkdirSync(APT_DIR, { recursive: true });
  if (fs.existsSync(TOKEN_FILE)) {
    const existing = fs.readFileSync(TOKEN_FILE, "utf8").trim();
    if (existing.length >= 16) return existing;
  }
  const generated = `wgapt_${crypto.randomBytes(24).toString("hex")}`;
  fs.writeFileSync(TOKEN_FILE, `${generated}\n`, { mode: 0o600 });
  return generated;
}

const VALID_TOKEN = loadOrCreateToken();

function timingSafeEqualStr(a, b) {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function isAuthorized(req) {
  const auth = req.headers.authorization || "";
  if (!auth.startsWith("Basic ")) return false;
  let decoded = "";
  try {
    decoded = Buffer.from(auth.slice(6).trim(), "base64").toString("utf8");
  } catch {
    return false;
  }
  const idx = decoded.indexOf(":");
  if (idx === -1) return false;
  const user = decoded.slice(0, idx);
  const pass = decoded.slice(idx + 1);
  return user === "workgrid" && timingSafeEqualStr(pass, VALID_TOKEN);
}

const server = http.createServer((req, res) => {
  if (!isAuthorized(req)) {
    res.writeHead(401, {
      "WWW-Authenticate": 'Basic realm="WorkGrid Private APT"',
      "Content-Type": "text/plain",
    });
    res.end("401 Unauthorized: Valid WorkGrid APT token required.\n");
    return;
  }

  const urlPath = decodeURIComponent((req.url || "/").split("?")[0] || "/");
  // Prevent directory traversal & never serve dotfiles (.apt-token)
  const relPath = urlPath.replace(/^\/+/, "");
  if (!relPath || relPath.includes("..") || path.basename(relPath).startsWith(".")) {
    res.writeHead(403, { "Content-Type": "text/plain" });
    res.end("403 Forbidden\n");
    return;
  }

  const fullPath = path.resolve(APT_DIR, relPath);
  if (!fullPath.startsWith(APT_DIR + path.sep) || !fs.existsSync(fullPath)) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("404 Not Found\n");
    return;
  }

  const stat = fs.statSync(fullPath);
  if (!stat.isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("404 Not Found\n");
    return;
  }

  const contentType = fullPath.endsWith(".deb")
    ? "application/vnd.debian.binary-package"
    : fullPath.endsWith(".gz")
      ? "application/gzip"
      : "text/plain; charset=utf-8";

  res.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": stat.size,
  });
  fs.createReadStream(fullPath).pipe(res);
});

server.listen(PORT, HOST, () => {
  console.log(`[workgrid-apt] Locked private APT server listening on http://${HOST}:${PORT}`);
  console.log(`[workgrid-apt] Token file: ${TOKEN_FILE}`);
  console.log(`[workgrid-apt] Only requests authenticated with username "workgrid" and your private token are allowed.`);
});
