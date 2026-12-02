import { and, asc, eq, lte } from "drizzle-orm";
import { getDb } from "../../db/index";
import { backgroundJobs, type BackgroundJobRow } from "../../db/schema";
import { newId } from "../../lib/id";

export interface EnqueueOptions {
  runAt?: number;
  maxAttempts?: number;
}

export function enqueueJob(
  type: string,
  payload: Record<string, unknown> = {},
  options: EnqueueOptions = {},
): BackgroundJobRow {
  const db = getDb();
  const now = Date.now();
  const row = {
    id: newId("job"),
    type,
    payloadJson: JSON.stringify(payload),
    status: "pending" as const,
    runAt: options.runAt ?? now,
    attempts: 0,
    maxAttempts: options.maxAttempts ?? 5,
    lastError: null,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(backgroundJobs).values(row).run();
  return row;
}

/**
 * Claims the next due pending job atomically using a conditional update.
 */
export function claimNextJob(): BackgroundJobRow | null {
  const db = getDb();
  const now = Date.now();

  const candidate = db
    .select()
    .from(backgroundJobs)
    .where(and(eq(backgroundJobs.status, "pending"), lte(backgroundJobs.runAt, now)))
    .orderBy(asc(backgroundJobs.runAt))
    .limit(1)
    .get();

  if (!candidate) return null;

  const updated = db
    .update(backgroundJobs)
    .set({
      status: "running",
      attempts: candidate.attempts + 1,
      updatedAt: now,
    })
    .where(and(eq(backgroundJobs.id, candidate.id), eq(backgroundJobs.status, "pending")))
    .returning()
    .get();

  return updated ?? null;
}

export function completeJob(id: string): void {
  const db = getDb();
  db.update(backgroundJobs)
    .set({
      status: "done",
      lastError: null,
      updatedAt: Date.now(),
    })
    .where(eq(backgroundJobs.id, id))
    .run();
}

export function failJob(job: BackgroundJobRow, errorMessage: string): void {
  const db = getDb();
  const now = Date.now();
  const exhausted = job.attempts >= job.maxAttempts;
  // Exponential backoff: 10s, 30s, 90s, 270s...
  const backoffMs = Math.min(30 * 60_000, 10_000 * Math.pow(3, Math.max(0, job.attempts - 1)));

  db.update(backgroundJobs)
    .set({
      status: exhausted ? "failed" : "pending",
      runAt: exhausted ? job.runAt : now + backoffMs,
      lastError: errorMessage.slice(0, 2000),
      updatedAt: now,
    })
    .where(eq(backgroundJobs.id, job.id))
    .run();
}

/**
 * Resets any jobs left in 'running' state after an unclean container crash.
 */
export function recoverStuckJobs(): number {
  const db = getDb();
  const now = Date.now();
  const result = db
    .update(backgroundJobs)
    .set({ status: "pending", updatedAt: now })
    .where(eq(backgroundJobs.status, "running"))
    .run();
  return result.changes;
}
