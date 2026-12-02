import { NextResponse } from "next/server";
import { getSqlite } from "@/db/index";
import { backgroundWorker } from "@/modules/jobs/worker";
import { wsHub } from "@/modules/ws/hub";

export const dynamic = "force-dynamic";

export function GET() {
  try {
    const sqlite = getSqlite();
    const check = sqlite.prepare("SELECT 1 AS ok").get() as { ok: number } | undefined;
    if (check?.ok !== 1) {
      return NextResponse.json({ status: "unhealthy", db: "error" }, { status: 503 });
    }
    return NextResponse.json(
      {
        status: "ok",
        db: "ok",
        worker: backgroundWorker.isRunning() ? "running" : "stopped",
        wsConnections: wsHub.getConnectionCount(),
        uptimeSec: Math.floor(process.uptime()),
      },
      { status: 200 },
    );
  } catch (err) {
    return NextResponse.json(
      {
        status: "unhealthy",
        error: err instanceof Error ? err.message : "Database check failed",
      },
      { status: 503 },
    );
  }
}
