import { and, inArray, lt } from "drizzle-orm";
import { getDb, getSqlite } from "../../db/index";
import { backgroundJobs, sessions, type BackgroundJobRow } from "../../db/schema";
import { claimNextJob, completeJob, enqueueJob, failJob, recoverStuckJobs } from "./queue";

export type JobHandler = (payload: Record<string, unknown>, job: BackgroundJobRow) => Promise<void>;
export type PeriodicHook = () => Promise<void>;

const handlers = new Map<string, JobHandler>();
const periodicHooks: PeriodicHook[] = [];

export function registerJobHandler(type: string, handler: JobHandler): void {
  handlers.set(type, handler);
}

export function registerPeriodicHook(hook: PeriodicHook): void {
  if (!periodicHooks.includes(hook)) {
    periodicHooks.push(hook);
  }
}

// Built-in Phase 0 maintenance job: prune expired sessions and old done jobs
registerJobHandler("cleanup.retention", async () => {
  const db = getDb();
  const now = Date.now();
  db.delete(sessions).where(lt(sessions.expiresAt, now)).run();
  // Remove only completed/failed jobs older than 7 days (never delete future pending jobs)
  const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;
  db.delete(backgroundJobs)
    .where(
      and(
        inArray(backgroundJobs.status, ["done", "failed"]),
        lt(backgroundJobs.updatedAt, sevenDaysAgo),
      ),
    )
    .run();
  try {
    getSqlite().pragma("wal_checkpoint(PASSIVE)");
  } catch {
    // ignore checkpoint errors
  }
});

class BackgroundWorker {
  private pollTimer: NodeJS.Timeout | null = null;
  private cronTimer: NodeJS.Timeout | null = null;
  private processing = false;
  private cronRunning = false;
  private running = false;
  private lastTickAt = 0;

  start(): void {
    if (this.running) return;
    this.running = true;
    const recovered = recoverStuckJobs();
    if (recovered > 0) {
      console.log(`[worker] Recovered ${recovered} interrupted job(s)`);
    }

    // Poll job queue every 2 seconds
    this.pollTimer = setInterval(() => {
      void this.tick();
    }, 2_000);
    this.pollTimer.unref();

    // Scheduler tick every 30 seconds (digests, 2h/30m/5m event reminders, maintenance)
    this.cronTimer = setInterval(() => {
      if (this.cronRunning || !this.running) return;
      this.cronRunning = true;
      void (async () => {
        try {
          this.scheduleMaintenance();
          for (const hook of periodicHooks) {
            try {
              await hook();
            } catch (err) {
              console.error("[worker] Periodic hook error:", err);
            }
          }
        } finally {
          this.cronRunning = false;
        }
      })();
    }, 30_000);
    this.cronTimer.unref();

    // Run an initial tick immediately
    void this.tick();
  }

  stop(): void {
    this.running = false;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.cronTimer) {
      clearInterval(this.cronTimer);
      this.cronTimer = null;
    }
  }

  isRunning(): boolean {
    return this.running;
  }

  getLastTickAt(): number {
    return this.lastTickAt;
  }

  private lastCleanupScheduledAt = 0;

  private scheduleMaintenance(): void {
    const now = Date.now();
    // Schedule cleanup.retention every 6 hours
    if (now - this.lastCleanupScheduledAt >= 6 * 60 * 60 * 1000) {
      this.lastCleanupScheduledAt = now;
      enqueueJob("cleanup.retention", {});
    }
  }

  async tick(): Promise<void> {
    if (this.processing || !this.running) return;
    this.processing = true;
    this.lastTickAt = Date.now();

    try {
      let processed = 0;
      while (processed < 10) {
        const job = claimNextJob();
        if (!job) break;
        processed += 1;

        const handler = handlers.get(job.type);
        if (!handler) {
          failJob(job, `No handler registered for job type "${job.type}"`);
          continue;
        }

        try {
          const payload = JSON.parse(job.payloadJson) as Record<string, unknown>;
          await handler(payload, job);
          completeJob(job.id);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          failJob(job, msg);
        }
      }
    } finally {
      this.processing = false;
    }
  }
}

const globalForWorker = globalThis as unknown as { __workgridWorker?: BackgroundWorker };
export const backgroundWorker =
  globalForWorker.__workgridWorker ?? (globalForWorker.__workgridWorker = new BackgroundWorker());
