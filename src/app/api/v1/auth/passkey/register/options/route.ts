import { apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { createPasskeyRegistrationOptions } from "@/modules/auth/passkeys";
import { getBranding } from "@/modules/branding/service";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { allowApiKey: false, requireStepUp: true });
  if (!auth.ok) return auth.response;

  const brand = getBranding();
  const options = await createPasskeyRegistrationOptions(auth.ctx.user, brand.appName);
  return apiOk({ options });
}
