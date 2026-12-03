import { NextResponse } from "next/server";
import { apiError } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { handleMcpJsonRpc, type JsonRpcRequest } from "@/modules/mcp/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = authenticateRequest(req);
  if (!auth.ok) return auth.response;

  let body: JsonRpcRequest;
  try {
    body = (await req.json()) as JsonRpcRequest;
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON-RPC request");
  }

  if (body.jsonrpc !== "2.0" || !body.method) {
    return apiError(400, "VALIDATION_ERROR", "Expected JSON-RPC 2.0 payload");
  }

  const response = handleMcpJsonRpc(auth.ctx, body);
  return NextResponse.json(response, { status: 200 });
}
