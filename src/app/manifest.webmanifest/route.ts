import { NextResponse } from "next/server";
import { buildWebManifest } from "@/modules/branding/manifest";

export const dynamic = "force-dynamic";

export function GET() {
  const manifest = buildWebManifest();
  return new NextResponse(JSON.stringify(manifest, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "public, max-age=60",
    },
  });
}
