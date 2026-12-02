import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { computeAccentVars } from "@/lib/color";
import { getBranding } from "@/modules/branding/service";
import "./globals.css";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  const brand = getBranding();
  const v = brand.updatedAt;
  return {
    title: {
      default: brand.appName,
      template: `%s · ${brand.appName}`,
    },
    description: brand.tagline || `${brand.appName} self-hosted workspace`,
    manifest: "/manifest.webmanifest",
    icons: {
      icon: `/api/branding/asset/favicon?v=${v}`,
      apple: `/api/branding/asset/apple-touch-icon?v=${v}`,
    },
  };
}

export function generateViewport(): Viewport {
  const brand = getBranding();
  return {
    themeColor: brand.accentColor,
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
  };
}

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('wg_theme');if(t==='light'||t==='dark'){document.documentElement.setAttribute('data-theme',t);}}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  const brand = getBranding();
  const accentVars = computeAccentVars(brand.accentColor);

  return (
    <html lang="en" style={accentVars as React.CSSProperties} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
