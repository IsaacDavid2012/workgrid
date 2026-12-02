import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { getDb } from "../../db/index";
import { brandingSettings, type BrandingRow } from "../../db/schema";
import { getConfig } from "../../lib/config";
import { validateAccentColor } from "../../lib/color";
import { blobStorage } from "../../lib/storage";

export const BRANDING_ROW_ID = "default";

export interface BrandingPublic {
  appName: string;
  tagline: string;
  accentColor: string;
  accentForeground: "#ffffff" | "#0f172a";
  hasLogo: boolean;
  hasDarkLogo: boolean;
  hasIcon: boolean;
  footerText: string;
  supportUrl: string;
  updatedAt: number;
}

interface DeclarativeBrandingFile {
  appName?: string;
  tagline?: string;
  accentColor?: string;
  footerText?: string;
  supportUrl?: string;
}

function loadDeclarativeFile(): DeclarativeBrandingFile {
  const filePath = path.join(getConfig().dataDir, "branding.json");
  try {
    if (!fs.existsSync(filePath)) return {};
    const raw = fs.readFileSync(filePath, "utf8");
    return JSON.parse(raw) as DeclarativeBrandingFile;
  } catch {
    return {};
  }
}

export function ensureBrandingInitialized(): BrandingRow {
  const db = getDb();
  const existing = db
    .select()
    .from(brandingSettings)
    .where(eq(brandingSettings.id, BRANDING_ROW_ID))
    .get();
  if (existing) return existing;

  const { brandDefaults } = getConfig();
  const fileOverrides = loadDeclarativeFile();
  const candidateAccent = fileOverrides.accentColor || brandDefaults.accentColor;
  const accentColor = validateAccentColor(candidateAccent).valid ? candidateAccent : "#2563eb";

  const row: BrandingRow = {
    id: BRANDING_ROW_ID,
    appName: (fileOverrides.appName || brandDefaults.appName).slice(0, 64),
    tagline: (fileOverrides.tagline || brandDefaults.tagline).slice(0, 160),
    accentColor,
    logoKey: null,
    darkLogoKey: null,
    iconKey: null,
    footerText: (fileOverrides.footerText || "").slice(0, 200),
    supportUrl: (fileOverrides.supportUrl || "").slice(0, 300),
    updatedAt: Date.now(),
  };

  db.insert(brandingSettings).values(row).onConflictDoNothing().run();
  return (
    db.select().from(brandingSettings).where(eq(brandingSettings.id, BRANDING_ROW_ID)).get() ?? row
  );
}

export function getBranding(): BrandingPublic {
  const row = ensureBrandingInitialized();
  const accent = validateAccentColor(row.accentColor);
  return {
    appName: row.appName,
    tagline: row.tagline,
    accentColor: row.accentColor,
    accentForeground: accent.foreground,
    hasLogo: Boolean(row.logoKey),
    hasDarkLogo: Boolean(row.darkLogoKey),
    hasIcon: Boolean(row.iconKey),
    footerText: row.footerText,
    supportUrl: row.supportUrl,
    updatedAt: row.updatedAt,
  };
}

export function updateBranding(patch: {
  appName?: string;
  tagline?: string;
  accentColor?: string;
  footerText?: string;
  supportUrl?: string;
}): BrandingPublic {
  const current = ensureBrandingInitialized();
  const updates: Partial<BrandingRow> = { updatedAt: Date.now() };

  if (patch.appName !== undefined) {
    const trimmed = patch.appName.trim();
    if (!trimmed || trimmed.length > 64) {
      throw new Error("App Name must be between 1 and 64 characters");
    }
    updates.appName = trimmed;
  }

  if (patch.tagline !== undefined) {
    updates.tagline = patch.tagline.trim().slice(0, 160);
  }

  if (patch.accentColor !== undefined) {
    const check = validateAccentColor(patch.accentColor.trim());
    if (!check.valid) {
      throw new Error(check.reason || "Invalid accent color");
    }
    updates.accentColor = patch.accentColor.trim().toLowerCase();
  }

  if (patch.footerText !== undefined) {
    updates.footerText = patch.footerText.trim().slice(0, 200);
  }

  if (patch.supportUrl !== undefined) {
    const url = patch.supportUrl.trim();
    if (url && !/^https?:\/\//i.test(url)) {
      throw new Error("Support URL must start with http:// or https://");
    }
    updates.supportUrl = url.slice(0, 300);
  }

  const db = getDb();
  db.update(brandingSettings)
    .set(updates)
    .where(eq(brandingSettings.id, current.id))
    .run();

  return getBranding();
}

export type BrandingAssetKind = "logo" | "darkLogo" | "icon";

export async function saveBrandingAsset(
  kind: BrandingAssetKind,
  buffer: Buffer,
): Promise<BrandingPublic> {
  if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
    throw new Error("Image must be between 1 byte and 5 MB");
  }

  const current = ensureBrandingInitialized();
  const db = getDb();
  const now = Date.now();

  if (kind === "icon") {
    // Generate all PWA and favicon sizes from uploaded square/image icon
    const [icon192, icon512, apple180, fav32] = await Promise.all([
      sharp(buffer).resize(192, 192, { fit: "cover" }).png().toBuffer(),
      sharp(buffer).resize(512, 512, { fit: "cover" }).png().toBuffer(),
      sharp(buffer).resize(180, 180, { fit: "cover" }).png().toBuffer(),
      sharp(buffer).resize(32, 32, { fit: "cover" }).png().toBuffer(),
    ]);

    await Promise.all([
      blobStorage.put("branding/icon-192.png", icon192),
      blobStorage.put("branding/icon-512.png", icon512),
      blobStorage.put("branding/apple-touch-icon.png", apple180),
      blobStorage.put("branding/favicon.png", fav32),
    ]);

    db.update(brandingSettings)
      .set({ iconKey: "branding/icon-512.png", updatedAt: now })
      .where(eq(brandingSettings.id, current.id))
      .run();
  } else {
    // Normalize logo to PNG (max height 128px, preserving aspect ratio)
    const normalized = await sharp(buffer)
      .resize({ height: 128, width: 512, fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer();

    const key = kind === "logo" ? "branding/logo.png" : "branding/dark-logo.png";
    await blobStorage.put(key, normalized);

    db.update(brandingSettings)
      .set(kind === "logo" ? { logoKey: key, updatedAt: now } : { darkLogoKey: key, updatedAt: now })
      .where(eq(brandingSettings.id, current.id))
      .run();
  }

  return getBranding();
}

export function renderFallbackSvgIcon(appName: string, accentColor: string, fgColor: string): string {
  const initial = (appName.trim()[0] || "W").toUpperCase().replace(/[^A-Z0-9]/g, "W");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="112" fill="${accentColor}"/>
  <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="${fgColor}" font-family="system-ui, -apple-system, sans-serif" font-weight="700" font-size="270">${initial}</text>
</svg>`;
}
