import { NextResponse } from "next/server";
import { authenticateRequest } from "@/modules/auth/guard";
import { buildJmapSession } from "@/modules/interop/jmap";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "mail:read" });
  if (!auth.ok) return auth.response;

  return NextResponse.json(buildJmapSession(auth.ctx), { status: 200 });
}
