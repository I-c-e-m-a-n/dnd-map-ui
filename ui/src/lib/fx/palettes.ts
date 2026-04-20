/**
 * FX Palette definitions — procedural color sets for each damage/visual type.
 *
 * Each palette provides:
 *   primary   — main fill/stroke color
 *   secondary — accent/glow color
 *   glow      — outer glow color (typically low-alpha version of primary)
 *   bg        — background fill (very low alpha)
 *
 * All colors are CSS strings. Palettes are keyed by the EffectPalette enum values.
 */

export interface PaletteColors {
  primary: string;
  secondary: string;
  glow: string;
  bg: string;
}

export const PALETTES: Record<string, PaletteColors> = {
  arcane: {
    primary: "rgba(160, 100, 255, 0.9)",
    secondary: "rgba(200, 160, 255, 0.7)",
    glow: "rgba(160, 100, 255, 0.3)",
    bg: "rgba(120, 60, 200, 0.12)",
  },
  fire: {
    primary: "rgba(255, 120, 30, 0.9)",
    secondary: "rgba(255, 200, 60, 0.7)",
    glow: "rgba(255, 80, 0, 0.3)",
    bg: "rgba(255, 80, 0, 0.12)",
  },
  ice: {
    primary: "rgba(100, 200, 255, 0.9)",
    secondary: "rgba(180, 230, 255, 0.7)",
    glow: "rgba(80, 180, 255, 0.3)",
    bg: "rgba(80, 180, 255, 0.1)",
  },
  necrotic: {
    primary: "rgba(80, 200, 80, 0.9)",
    secondary: "rgba(40, 120, 40, 0.7)",
    glow: "rgba(60, 180, 60, 0.25)",
    bg: "rgba(30, 100, 30, 0.12)",
  },
  holy: {
    primary: "rgba(255, 230, 140, 0.9)",
    secondary: "rgba(255, 255, 200, 0.7)",
    glow: "rgba(255, 220, 100, 0.35)",
    bg: "rgba(255, 220, 100, 0.1)",
  },
  lightning: {
    primary: "rgba(180, 200, 255, 0.95)",
    secondary: "rgba(220, 230, 255, 0.8)",
    glow: "rgba(150, 180, 255, 0.4)",
    bg: "rgba(150, 180, 255, 0.1)",
  },
  poison: {
    primary: "rgba(120, 220, 50, 0.9)",
    secondary: "rgba(180, 255, 80, 0.7)",
    glow: "rgba(100, 200, 30, 0.3)",
    bg: "rgba(80, 160, 20, 0.12)",
  },
  force: {
    primary: "rgba(200, 200, 255, 0.9)",
    secondary: "rgba(230, 230, 255, 0.7)",
    glow: "rgba(180, 180, 255, 0.3)",
    bg: "rgba(180, 180, 255, 0.08)",
  },
  psychic: {
    primary: "rgba(220, 100, 220, 0.9)",
    secondary: "rgba(255, 160, 255, 0.7)",
    glow: "rgba(200, 80, 200, 0.3)",
    bg: "rgba(180, 60, 180, 0.1)",
  },
  shadow: {
    primary: "rgba(80, 60, 100, 0.9)",
    secondary: "rgba(120, 100, 140, 0.7)",
    glow: "rgba(60, 40, 80, 0.3)",
    bg: "rgba(40, 20, 60, 0.15)",
  },
  neutral: {
    primary: "rgba(200, 200, 200, 0.9)",
    secondary: "rgba(240, 240, 240, 0.7)",
    glow: "rgba(180, 180, 180, 0.25)",
    bg: "rgba(180, 180, 180, 0.08)",
  },
};

/** Get palette colors with fallback to neutral. */
export function getPalette(name: string): PaletteColors {
  return PALETTES[name] ?? PALETTES.neutral;
}
