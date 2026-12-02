const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function isValidHexColor(hex: string): boolean {
  return HEX_COLOR_RE.test(hex.trim());
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace("#", "");
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function relativeLuminance({ r, g, b }: { r: number; g: number; b: number }): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexToRgb(hexA));
  const l2 = relativeLuminance(hexToRgb(hexB));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export interface AccentValidationResult {
  valid: boolean;
  foreground: "#ffffff" | "#0f172a";
  contrastWithForeground: number;
  reason?: string;
}

/**
 * Picks accessible button foreground (#ffffff or #0f172a) and enforces WCAG AA (>= 4.5:1).
 */
export function validateAccentColor(hex: string): AccentValidationResult {
  if (!isValidHexColor(hex)) {
    return {
      valid: false,
      foreground: "#ffffff",
      contrastWithForeground: 0,
      reason: "Color must be a 6-digit hex code like #2563eb",
    };
  }
  const whiteRatio = contrastRatio(hex, "#ffffff");
  const darkRatio = contrastRatio(hex, "#0f172a");
  const foreground = whiteRatio >= darkRatio ? "#ffffff" : "#0f172a";
  const best = Math.max(whiteRatio, darkRatio);

  if (best < 4.5) {
    return {
      valid: false,
      foreground,
      contrastWithForeground: Number(best.toFixed(2)),
      reason: `Contrast ratio (${best.toFixed(2)}:1) is below WCAG AA minimum of 4.5:1`,
    };
  }

  return {
    valid: true,
    foreground,
    contrastWithForeground: Number(best.toFixed(2)),
  };
}

export function computeAccentVars(hex: string): Record<string, string> {
  const safeHex = isValidHexColor(hex) ? hex : "#2563eb";
  const { r, g, b } = hexToRgb(safeHex);
  const validation = validateAccentColor(safeHex);
  const darken = (v: number) => Math.max(0, Math.round(v * 0.85));
  const hoverHex = `#${[darken(r), darken(g), darken(b)]
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")}`;

  return {
    "--accent": safeHex,
    "--accent-hover": hoverHex,
    "--accent-fg": validation.foreground,
    "--accent-soft": `rgba(${r}, ${g}, ${b}, 0.12)`,
    "--accent-ring": `rgba(${r}, ${g}, ${b}, 0.35)`,
  };
}
