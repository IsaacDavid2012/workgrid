import { count } from "drizzle-orm";
import { getDb } from "@/db/index";
import { users } from "@/db/schema";
import { apiOk } from "@/lib/http";
import { getBranding } from "@/modules/branding/service";

export const dynamic = "force-dynamic";

export function GET() {
  const db = getDb();
  const row = db.select({ total: count() }).from(users).get();
  const needsSetup = (row?.total ?? 0) === 0;
  return apiOk({
    needsSetup,
    branding: getBranding(),
  });
}
