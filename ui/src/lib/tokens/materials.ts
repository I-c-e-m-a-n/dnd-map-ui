/**
 * Token Material System — consistent visual language for all token shapes.
 *
 * Provides:
 *   - Base material (token color, subtle metalness)
 *   - Rim/accent material (darker, slight emissive)
 *   - Emissive glow material (selection highlight)
 *   - Outline ring material (base puck glow)
 *   - Transparent/ghost material (ooze, portals)
 *
 * All materials are parameterized by token color and selection state.
 * No external textures — purely procedural via Three.js StandardMaterial.
 */

// ---------------------------------------------------------------------------
// Color manipulation helpers
// ---------------------------------------------------------------------------

function hexToComponents(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

function componentsToHex(r: number, g: number, b: number): string {
  return "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
}

export function darkenHex(hex: string, amount: number): string {
  const [r, g, b] = hexToComponents(hex);
  return componentsToHex(r * (1 - amount), g * (1 - amount), b * (1 - amount));
}

export function lightenHex(hex: string, amount: number): string {
  const [r, g, b] = hexToComponents(hex);
  return componentsToHex(r + (255 - r) * amount, g + (255 - g) * amount, b + (255 - b) * amount);
}

// ---------------------------------------------------------------------------
// Material property sets (used as spread props in JSX)
// ---------------------------------------------------------------------------

export interface TokenMaterialProps {
  color: string;
  emissive: string;
  emissiveIntensity: number;
  metalness?: number;
  roughness?: number;
}

/** Primary body material — token color with subtle emissive. */
export function baseMatProps(color: string, selected: boolean): TokenMaterialProps {
  return {
    color,
    emissive: color,
    emissiveIntensity: selected ? 0.55 : 0.2,
    metalness: 0.15,
    roughness: 0.7,
  };
}

/** Rim/accent material — darker shade, slightly more emissive. */
export function rimMatProps(color: string, selected: boolean): TokenMaterialProps {
  return {
    color: darkenHex(color, 0.3),
    emissive: color,
    emissiveIntensity: selected ? 0.4 : 0.15,
    metalness: 0.3,
    roughness: 0.5,
  };
}

/** Highlight accent — lighter shade for top/crest details. */
export function accentMatProps(color: string, selected: boolean): TokenMaterialProps {
  return {
    color: lightenHex(color, 0.25),
    emissive: lightenHex(color, 0.15),
    emissiveIntensity: selected ? 0.6 : 0.25,
    metalness: 0.1,
    roughness: 0.6,
  };
}

/** Translucent material — for ooze, portals, ghosts. */
export function ghostMatProps(color: string, selected: boolean, opacity = 0.6): TokenMaterialProps & { transparent: boolean; opacity: number } {
  return {
    color,
    emissive: color,
    emissiveIntensity: selected ? 0.5 : 0.2,
    metalness: 0.0,
    roughness: 0.4,
    transparent: true,
    opacity,
  };
}

/** Special hard-coded accent (e.g. fiend horns, celestial halo). */
export function specialMatProps(specialColor: string, emissiveIntensity = 0.4): TokenMaterialProps {
  return {
    color: specialColor,
    emissive: specialColor,
    emissiveIntensity,
    metalness: 0.2,
    roughness: 0.5,
  };
}

// ---------------------------------------------------------------------------
// Base puck constants
// ---------------------------------------------------------------------------

/** Base puck (disc) height as a fraction of token height. */
export const PUCK_HEIGHT_FRAC = 0.08;

/** Base puck radius multiplier over token radius. */
export const PUCK_RADIUS_MULT = 1.15;

/** Facing notch depth as fraction of puck radius. */
export const NOTCH_DEPTH_FRAC = 0.12;

/** Outer glow ring width in world units (added to puck radius). */
export const GLOW_RING_WIDTH = 0.08;
