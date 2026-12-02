import { desc } from "drizzle-orm";
import { getDb } from "@/db/index";
import { backgroundJobs } from "@/db/schema";
import { apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { backgroundWorker } from "@/modules/jobs/worker";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { requireAdmin: true });
  if (!auth.ok) return auth.response;

  const db = getDb();
  const rows = db
    .select()
    .from(backgroundJobs)
    .orderBy(desc(backgroundJobs.createdAt))
    .limit(50)
    .all();

  return apiOk({
    workerRunning: backgroundWorker.isRunning(),
    lastTickAt: backgroundWorker.getLastTickAt(),
    items: rows,
  });
}
