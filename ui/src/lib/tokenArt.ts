/**
 * Procedural token rendering — no external images.
 *
 * Visual layers (bottom to top):
 *   1. Base circle with radial gradient (darker rim → lighter center)
 *   2. Border ring (2px, slightly darker than base color)
 *   3. Initials text (first letter of each word in name, max 2 chars)
 *   4. Fly indicator (chevron wings, top-right) when token.fly === true
 *   5. Status marker dots row (bottom, reserved — renders when conditions provided)
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface TokenLike {
  name: string;
  color: string;
  fly: boolean;
}

export interface RenderOptions {
  /** Whether this token is currently selected. Adds highlight ring. */
  selected?: boolean;
  /** Optional status condition colors to render as dots. */
  statusColors?: string[];
  /** Device pixel ratio for sharp rendering. Default 1. */
  dpr?: number;
}

// ---------------------------------------------------------------------------
// Color helpers
// ---------------------------------------------------------------------------

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

function rgbToHex(r: number, g: number, b: number): string {
  return "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
}

function lighten(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const f = (v: number) => Math.min(255, Math.round(v + (255 - v) * amount));
  return rgbToHex(f(r), f(g), f(b));
}

function darken(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const f = (v: number) => Math.max(0, Math.round(v * (1 - amount)));
  return rgbToHex(f(r), f(g), f(b));
}

function contrastText(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.5 ? "#1a1a2e" : "#ffffff";
}

// ---------------------------------------------------------------------------
// Initials extraction
// ---------------------------------------------------------------------------

export function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].charAt(0).toUpperCase();
  return (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
}

// ---------------------------------------------------------------------------
// Core renderer
// ---------------------------------------------------------------------------

export function renderTokenToCanvas(
  ctx: CanvasRenderingContext2D,
  token: TokenLike,
  pxSize: number,
  options: RenderOptions = {}
): void {
  const { selected = false, statusColors = [], dpr = 1 } = options;
  const s = pxSize;
  const cx = s / 2;
  const cy = s / 2;
  const radius = s * 0.42;
  const borderWidth = Math.max(1.5, s * 0.04);

  ctx.save();
  ctx.clearRect(0, 0, s, s);

  // -- 1. Base circle with radial gradient --------------------------------
  const grad = ctx.createRadialGradient(
    cx - radius * 0.25,
    cy - radius * 0.25,
    radius * 0.1,
    cx,
    cy,
    radius
  );
  grad.addColorStop(0, lighten(token.color, 0.3));
  grad.addColorStop(0.7, token.color);
  grad.addColorStop(1, darken(token.color, 0.2));

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();

  // -- 2. Border ring -----------------------------------------------------
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = darken(token.color, 0.35);
  ctx.lineWidth = borderWidth;
  ctx.stroke();

  // -- Selection highlight ------------------------------------------------
  if (selected) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius + borderWidth + 1.5, 0, Math.PI * 2);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = Math.max(1.5, s * 0.03);
    ctx.setLineDash([s * 0.06, s * 0.04]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // -- 3. Initials text ---------------------------------------------------
  const initials = getInitials(token.name);
  const fontSize = Math.round(s * (initials.length > 1 ? 0.3 : 0.38));
  ctx.font = `bold ${fontSize}px -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = contrastText(token.color);

  // Subtle text shadow for readability
  ctx.shadowColor = "rgba(0,0,0,0.4)";
  ctx.shadowBlur = s * 0.04;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = s * 0.01;
  ctx.fillText(initials, cx, cy + s * 0.01);

  // Reset shadow
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;

  // -- 4. Fly indicator (chevron wings, top-right) ------------------------
  if (token.fly) {
    const wingX = cx + radius * 0.55;
    const wingY = cy - radius * 0.55;
    const wingSize = s * 0.1;

    ctx.save();
    ctx.translate(wingX, wingY);
    ctx.strokeStyle = contrastText(token.color);
    ctx.lineWidth = Math.max(1, s * 0.025);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Left wing chevron
    ctx.beginPath();
    ctx.moveTo(-wingSize * 0.6, wingSize * 0.3);
    ctx.lineTo(-wingSize * 0.1, -wingSize * 0.4);
    ctx.lineTo(wingSize * 0.1, wingSize * 0.1);
    ctx.stroke();

    // Right wing chevron
    ctx.beginPath();
    ctx.moveTo(-wingSize * 0.1, wingSize * 0.1);
    ctx.lineTo(wingSize * 0.1, -wingSize * 0.4);
    ctx.lineTo(wingSize * 0.6, wingSize * 0.3);
    ctx.stroke();

    ctx.restore();
  }

  // -- 5. Status marker dots (bottom row) ---------------------------------
  if (statusColors.length > 0) {
    const dotRadius = Math.max(2, s * 0.04);
    const dotSpacing = dotRadius * 2.8;
    const totalWidth = (statusColors.length - 1) * dotSpacing;
    const startX = cx - totalWidth / 2;
    const dotY = cy + radius * 0.65;

    for (let i = 0; i < statusColors.length && i < 5; i++) {
      ctx.beginPath();
      ctx.arc(startX + i * dotSpacing, dotY, dotRadius, 0, Math.PI * 2);
      ctx.fillStyle = statusColors[i];
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.3)";
      ctx.lineWidth = 0.5;
      ctx.stroke();
    }
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Data URL with caching
// ---------------------------------------------------------------------------

const _cache = new Map<string, string>();

function cacheKey(token: TokenLike, pxSize: number, options: RenderOptions): string {
  return `${token.name}|${token.color}|${token.fly}|${pxSize}|${options.selected ?? false}|${(options.statusColors ?? []).join(",")}`;
}

/**
 * Returns a data:image/png URL for the token.
 * Results are cached by (name, color, fly, size, selected, statusColors).
 */
export function tokenDataURL(
  token: TokenLike,
  pxSize: number,
  options: RenderOptions = {}
): string {
  const key = cacheKey(token, pxSize, options);
  const cached = _cache.get(key);
  if (cached) return cached;

  const dpr = options.dpr ?? 1;
  let canvas: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D;
  try {
    canvas = document.createElement("canvas");
    canvas.width = pxSize * dpr;
    canvas.height = pxSize * dpr;
    const maybeCtx = canvas.getContext("2d");
    if (!maybeCtx) return "";
    ctx = maybeCtx;
  } catch {
    return "";
  }

  ctx.scale(dpr, dpr);
  renderTokenToCanvas(ctx, token, pxSize, options);

  const url = canvas.toDataURL("image/png");
  _cache.set(key, url);

  // Evict oldest entries if cache grows too large
  if (_cache.size > 256) {
    const oldest = _cache.keys().next().value!;
    _cache.delete(oldest);
  }

  return url;
}

/**
 * Clear the data URL cache. Call when token appearance parameters change globally.
 */
export function clearTokenCache(): void {
  _cache.clear();
}
