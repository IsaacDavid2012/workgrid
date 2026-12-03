import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, WebSocket } from "ws";
import { and, eq, gt } from "drizzle-orm";
import { getDb } from "../../db/index";
import { sessions, users } from "../../db/schema";
import { sha256Hex } from "../../lib/crypto";
import { getConfig } from "../../lib/config";

export const SESSION_COOKIE_NAME = "wg_session";

function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try {
        map[k] = decodeURIComponent(v);
      } catch {
        // Ignore malformed percent-encoding instead of crashing the process
      }
    }
  }
  return map;
}

export interface WsEvent {
  type: string;
  payload?: Record<string, unknown>;
  ts: number;
}

class WsHub {
  private readonly wss = new WebSocketServer({ noServer: true });
  private readonly socketsByUser = new Map<string, Set<WebSocket>>();
  private pingTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.wss.on("connection", (ws: WebSocket, _req: IncomingMessage, userId: string) => {
      let set = this.socketsByUser.get(userId);
      if (!set) {
        set = new Set();
        this.socketsByUser.set(userId, set);
      }
      set.add(ws);

      const aliveFlag = { alive: true };
      ws.on("pong", () => {
        aliveFlag.alive = true;
      });
      (ws as unknown as { __wgAlive: { alive: boolean } }).__wgAlive = aliveFlag;

      ws.send(JSON.stringify({ type: "connected", ts: Date.now() } satisfies WsEvent));

      ws.on("message", (raw) => {
        if (raw.toString() === "ping") {
          ws.send(JSON.stringify({ type: "pong", ts: Date.now() }));
        }
      });

      ws.on("close", () => {
        const userSet = this.socketsByUser.get(userId);
        if (userSet) {
          userSet.delete(ws);
          if (userSet.size === 0) this.socketsByUser.delete(userId);
        }
      });
    });

    this.pingTimer = setInterval(() => {
      for (const client of this.wss.clients) {
        const flag = (client as unknown as { __wgAlive?: { alive: boolean } }).__wgAlive;
        if (flag && !flag.alive) {
          client.terminate();
          continue;
        }
        if (flag) flag.alive = false;
        client.ping();
      }
    }, 30_000);
    this.pingTimer.unref();
  }

  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    // Verify Origin matches APP_URL (require Origin header on cookie-authenticated WS upgrade)
    const origin = req.headers.origin;
    const expectedOrigin = getConfig().appOrigin;
    if (!origin || origin !== expectedOrigin) {
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }

    const cookies = parseCookieHeader(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    if (!token) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    const db = getDb();
    const tokenHash = sha256Hex(token);
    const now = Date.now();
    const row = db
      .select({ userId: sessions.userId, disabled: users.disabled })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
      .get();

    if (!row || row.disabled) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this.wss.emit("connection", ws, req, row.userId);
    });
  }

  sendToUser(userId: string, event: Omit<WsEvent, "ts">): void {
    const set = this.socketsByUser.get(userId);
    if (!set || set.size === 0) return;
    const msg = JSON.stringify({ ...event, ts: Date.now() });
    for (const ws of set) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(msg);
      }
    }
  }

  broadcast(event: Omit<WsEvent, "ts">): void {
    const msg = JSON.stringify({ ...event, ts: Date.now() });
    for (const client of this.wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(msg);
      }
    }
  }

  getConnectionCount(): number {
    return this.wss.clients.size;
  }

  close(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    for (const client of this.wss.clients) {
      try {
        client.close(1001, "Server shutting down");
        client.terminate();
      } catch {
        // ignore
      }
    }
    this.socketsByUser.clear();
    this.wss.close();
  }
}

const globalForWs = globalThis as unknown as { __workgridWsHub?: WsHub };
export const wsHub = globalForWs.__workgridWsHub ?? (globalForWs.__workgridWsHub = new WsHub());
