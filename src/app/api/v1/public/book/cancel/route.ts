import { z } from "zod";
import { apiError, apiOk } from "@/lib/http";
import { cancelPublicBooking } from "@/modules/booking/service";

export const dynamic = "force-dynamic";

const CancelSchema = z.object({ token: z.string().min(10) });

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }

  const parsed = CancelSchema.safeParse(body);
  if (!parsed.success) return apiError(400, "VALIDATION_ERROR", "Cancel token is required");

  const ok = await cancelPublicBooking(parsed.data.token);
  if (!ok) return apiError(404, "NOT_FOUND", "Booking not found or already cancelled");
  return apiOk({ cancelled: true });
}
