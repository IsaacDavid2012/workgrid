import { apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { ensureVapidKeys } from "@/modules/notifications/vapid";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const auth = authenticateRequest(req);
  if (!auth.ok) return auth.response;

  const vapid = ensureVapidKeys();
  return apiOk({ publicKey: vapid.publicKey });
}
