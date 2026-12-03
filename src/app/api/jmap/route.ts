import { NextResponse } from "next/server";
import { apiError } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { executeJmapRequest, type JmapMethodCall } from "@/modules/interop/jmap";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "mail:read" });
  if (!auth.ok) return auth.response;

  let body: { using?: string[]; methodCalls?: JmapMethodCall[] };
  try {
    body = (await req.json()) as { using?: string[]; methodCalls?: JmapMethodCall[] };
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JMAP JSON request");
  }

  return NextResponse.json(executeJmapRequest(auth.ctx, body), { status: 200 });
}
