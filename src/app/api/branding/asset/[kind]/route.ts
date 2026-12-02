import { NextResponse } from "next/server";
import { blobStorage } from "@/lib/storage";
import { getBranding, renderFallbackSvgIcon } from "@/modules/branding/service";

export const dynamic = "force-dynamic";

const ASSET_MAP: Record<string, string> = {
  logo: "branding/logo.png",
  "dark-logo": "branding/dark-logo.png",
  "icon-192": "branding/icon-192.png",
  "icon-512": "branding/icon-512.png",
  "apple-touch-icon": "branding/apple-touch-icon.png",
  favicon: "branding/favicon.png",
};

export async function GET(
  _req: Request,
  context: { params: Promise<{ kind: string }> },
) {
  const { kind } = await context.params;
  const blobKey = ASSET_MAP[kind];
  if (!blobKey) {
    return NextResponse.json({ error: { code: "NOT_FOUND", message: "Unknown asset" } }, { status: 404 });
  }

  const data = await blobStorage.get(blobKey);
  if (data) {
    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=300",
      },
    });
  }

  // Fallback dynamically-generated SVG for icons/favicon
  if (kind !== "logo" && kind !== "dark-logo") {
    const brand = getBranding();
    const svg = renderFallbackSvgIcon(brand.appName, brand.accentColor, brand.accentForeground);
    return new NextResponse(svg, {
      status: 200,
      headers: {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": "public, max-age=60",
      },
    });
  }

  return NextResponse.json({ error: { code: "NOT_FOUND", message: "Asset not configured" } }, { status: 404 });
}
