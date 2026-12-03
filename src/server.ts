import http from "node:http";
import next from "next";
import { getConfig } from "./lib/config";
import { getSecurityHeaders } from "./lib/security-headers";
import { runMigrations } from "./db/migrate";
import { closeDb } from "./db/index";
import { backgroundWorker } from "./modules/jobs/worker";
import { wsHub } from "./modules/ws/hub";
import { ensureBrandingInitialized } from "./modules/branding/service";
import { registerInboundMailJob } from "./modules/mail/inbound";
import { registerOutboundMailJob } from "./modules/mail/outbound";
import { startSmtpInboundServer, stopSmtpInboundServer } from "./modules/mail/smtp-listener";
import { ensureVapidKeys } from "./modules/notifications/vapid";
import { runNotificationSchedulerTick } from "./modules/notifications/scheduler";
import { registerRssJobs, scheduleDueRssFetches } from "./modules/rss/service";
import { createFullBackup } from "./modules/backups/service";
import { handleNodeDavHttp } from "./modules/interop/dav";
import { registerPeriodicHook } from "./modules/jobs/worker";

async function boot() {
  const config = getConfig();
  const dev = config.nodeEnv !== "production";

  console.log(`[workgrid] Starting in ${config.nodeEnv} mode (DATA_DIR=${config.dataDir})`);

  // 1. Run forward-only SQLite migrations (with automatic pre-migration backup)
  const mig = await runMigrations();
  if (mig.applied.length > 0) {
    console.log(
      `[workgrid] Applied migrations: ${mig.applied.join(", ")}${
        mig.backupPath ? ` (backup: ${mig.backupPath})` : ""
      }`,
    );
  }

  // 2. Seed branding defaults & ensure VAPID Web Push keys exist
  ensureBrandingInitialized();
  ensureVapidKeys();

  // 3. Register mail/rss job handlers, 30s notification & RSS scheduler & start worker
  registerInboundMailJob();
  registerOutboundMailJob();
  registerRssJobs();
  let lastRssPollAt = 0;
  let lastDailyBackupAt = Date.now();
  registerPeriodicHook(async () => {
    try {
      await runNotificationSchedulerTick();
    } catch (err) {
      console.error("[workgrid] Notification scheduler error:", err);
    }
    const now = Date.now();
    if (now - lastRssPollAt >= 5 * 60_000) {
      lastRssPollAt = now;
      try {
        scheduleDueRssFetches();
      } catch (err) {
        console.error("[workgrid] RSS scheduler error:", err);
      }
    }
    if (now - lastDailyBackupAt >= 24 * 60 * 60 * 1000) {
      lastDailyBackupAt = now;
      try {
        await createFullBackup();
      } catch (err) {
        console.error("[workgrid] Daily backup error:", err);
      }
    }
  });
  backgroundWorker.start();
  console.log("[workgrid] Background job worker & scheduler started");

  // 3b. Start optional built-in inbound SMTP listener (disabled when SMTP_INBOUND_PORT=0)
  startSmtpInboundServer();

  // 4. Prepare Next.js App Router
  const app = next({ dev, hostname: config.hostname, port: config.port });
  const handle = app.getRequestHandler();
  await app.prepare();

  const secHeaders = getSecurityHeaders(config.isHttps);

  const server = http.createServer((req, res) => {
    // Attach socket remote IP for downstream Route Handlers when TRUST_PROXY=0
    const remoteIp = req.socket.remoteAddress?.replace(/^::ffff:/, "") || "127.0.0.1";
    req.headers["x-workgrid-remote-ip"] = remoteIp;

    // Apply hardened security headers to every response
    for (const [key, value] of Object.entries(secHeaders)) {
      res.setHeader(key, value);
    }

    // Route CalDAV/CardDAV directly so WebDAV verbs (PROPFIND, REPORT) work natively
    const pathname = (req.url || "").split("?")[0] || "";
    if (pathname.startsWith("/api/dav/")) {
      handleNodeDavHttp(req, res);
      return;
    }

    handle(req, res).catch((err) => {
      console.error("[workgrid] Unhandled request error:", err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            error: { code: "INTERNAL_ERROR", message: "Internal server error" },
          }),
        );
      }
    });
  });

  // WebSocket upgrades: /api/ws handled by WorkGrid WsHub; Next.js HMR handled in dev
  const nextUpgradeHandler = app.getUpgradeHandler();
  server.on("upgrade", (req, socket, head) => {
    const pathname = (req.url || "").split("?")[0];
    if (pathname === "/api/ws") {
      try {
        wsHub.handleUpgrade(req, socket, head);
      } catch (err) {
        console.error("[workgrid] WebSocket upgrade error:", err);
        socket.destroy();
      }
      return;
    }
    if (dev) {
      nextUpgradeHandler(req, socket, head);
      return;
    }
    socket.destroy();
  });

  server.listen(config.port, config.hostname, () => {
    console.log(
      `[workgrid] Ready on http://${config.hostname}:${config.port} (APP_URL=${config.appUrl})`,
    );
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[workgrid] Received ${signal}, shutting down gracefully...`);
    stopSmtpInboundServer();
    backgroundWorker.stop();
    wsHub.close();
    server.closeIdleConnections?.();
    server.close(() => {
      closeDb();
      process.exit(0);
    });
    setTimeout(() => {
      closeDb();
      process.exit(1);
    }, 5000).unref();
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("unhandledRejection", (reason) => {
    console.error("[workgrid] Unhandled promise rejection:", reason);
  });
  process.on("uncaughtException", (err) => {
    console.error("[workgrid] Uncaught exception:", err);
    shutdown("uncaughtException");
  });
}

boot().catch((err) => {
  console.error("[workgrid] Fatal boot error:", err);
  process.exit(1);
});
