import { apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { beginTotpSetup } from "@/modules/auth/totp";
import { getBranding } from "@/modules/branding/service";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { allowApiKey: false, requireStepUp: true });
  if (!auth.ok) return auth.response;

  const brand = getBranding();
  const setup = await beginTotpSetup(auth.ctx.user, brand.appName);
  return apiOk(setup);
}
