import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import {
  importContactsForUser,
  parseGoogleContactsCsv,
  parseVcard,
} from "@/modules/contacts/service";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "contacts:write" });
  if (!auth.ok) return auth.response;

  const ct = req.headers.get("content-type") || "";
  let text = "";
  let filename = "";

  if (ct.includes("multipart/form-data")) {
    const fd = await req.formData();
    const file = fd.get("file");
    if (!(file instanceof File)) return apiError(400, "VALIDATION_ERROR", "Missing .vcf or .csv file");
    filename = file.name.toLowerCase();
    text = await file.text();
  } else {
    text = await req.text();
  }

  const parsed =
    filename.endsWith(".vcf") || text.includes("BEGIN:VCARD")
      ? parseVcard(text)
      : parseGoogleContactsCsv(text);

  if (parsed.length === 0) {
    return apiError(400, "VALIDATION_ERROR", "No valid contacts found in file");
  }

  const result = importContactsForUser(auth.ctx.user.id, parsed);
  return apiOk(result, 201);
}
