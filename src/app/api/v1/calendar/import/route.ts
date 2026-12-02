import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { importIcsForUser } from "@/modules/calendar/ics";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = authenticateRequest(req, { requiredScope: "calendar:write" });
  if (!auth.ok) return auth.response;

  const contentType = req.headers.get("content-type") || "";
  let icsText = "";

  if (contentType.includes("multipart/form-data")) {
    const fd = await req.formData();
    const file = fd.get("file");
    if (!(file instanceof File)) {
      return apiError(400, "VALIDATION_ERROR", "Missing .ics file");
    }
    icsText = await file.text();
  } else if (contentType.includes("application/json")) {
    const body = (await req.json()) as { ics?: string };
    icsText = body.ics || "";
  } else {
    icsText = await req.text();
  }

  if (!icsText.includes("BEGIN:VCALENDAR")) {
    return apiError(400, "VALIDATION_ERROR", "Invalid iCalendar (.ics) content");
  }
  if (icsText.length > 10 * 1024 * 1024) {
    return apiError(413, "VALIDATION_ERROR", "iCalendar file exceeds 10 MB limit");
  }

  const result = importIcsForUser(auth.ctx.user.id, icsText, "import");
  return apiOk(result);
}
