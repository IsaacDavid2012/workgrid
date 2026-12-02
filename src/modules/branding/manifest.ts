import { getBranding } from "./service";

export function buildWebManifest() {
  const brand = getBranding();
  const shortName = brand.appName.length > 12 ? brand.appName.slice(0, 12) : brand.appName;
  const v = brand.updatedAt;

  return {
    name: brand.appName,
    short_name: shortName,
    description: brand.tagline || `${brand.appName} self-hosted workspace`,
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0f172a",
    theme_color: brand.accentColor,
    icons: brand.hasIcon
      ? [
          {
            src: `/api/branding/asset/icon-192?v=${v}`,
            sizes: "192x192",
            type: "image/png",
            purpose: "any maskable",
          },
          {
            src: `/api/branding/asset/icon-512?v=${v}`,
            sizes: "512x512",
            type: "image/png",
            purpose: "any maskable",
          },
        ]
      : [
          {
            src: `/api/branding/asset/icon-512?v=${v}`,
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any maskable",
          },
        ],
  };
}
