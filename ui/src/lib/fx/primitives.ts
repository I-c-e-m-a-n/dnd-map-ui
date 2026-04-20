/**
 * FX Primitives — Procedural shape drawing functions for Canvas 2D.
 *
 * All functions operate in world-pixel coordinates (pre-camera-transform).
 * The caller (renderer) applies camera transform before invoking these.
 *
 * Parameters:
 *   ctx     — Canvas 2D rendering context (already transformed)
 *   cx, cy  — Center of the effect in world pixels
 *   cellPx  — Cell size in pixels (for unit conversion)
 *   palette — PaletteColors for fill/stroke
 *   t       — Normalized animation time 0..1 (for pulsing/cycling)
 *   params  — Shape-specific parameters (radius, angle, etc.)
 */

import type { PaletteColors } from "./palettes.js";

// ---------------------------------------------------------------------------
// Hash noise (deterministic, cheap, no allocation)
// ---------------------------------------------------------------------------

function hashNoise(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1274126177) | 0;
  h = ((h ^ (h >> 13)) * 1103515245) | 0;
  return ((h & 0x7fffffff) / 0x7fffffff);
}

// ---------------------------------------------------------------------------
// Ring / Arcane Circle
// ---------------------------------------------------------------------------

export function drawRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  cellPx: number,
  palette: PaletteColors,
  t: number,
  radiusCells: number,
  intensity: number,
  opacity: number
): void {
  const r = radiusCells * cellPx;

  ctx.save();
  ctx.globalAlpha = opacity * intensity;

  // Outer glow
  ctx.beginPath();
  ctx.arc(cx, cy, r + cellPx * 0.15, 0, Math.PI * 2);
  ctx.strokeStyle = palette.glow;
  ctx.lineWidth = cellPx * 0.2;
  ctx.stroke();

  // Main ring
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = Math.max(2, cellPx * 0.06);
  ctx.stroke();

  // Inner decorative segments (arcane rune marks)
  const segCount = Math.min(12, Math.max(4, Math.round(radiusCells * 3)));
  const segAngle = (Math.PI * 2) / segCount;
  const innerR = r * 0.75;
  ctx.strokeStyle = palette.secondary;
  ctx.lineWidth = Math.max(1, cellPx * 0.03);
  for (let i = 0; i < segCount; i++) {
    const angle = segAngle * i + t * 0.5;
    const startAngle = angle - segAngle * 0.3;
    const endAngle = angle + segAngle * 0.3;
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, startAngle, endAngle);
    ctx.stroke();
  }

  // Background fill
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = palette.bg;
  ctx.fill();

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Sphere (filled circle with gradient)
// ---------------------------------------------------------------------------

export function drawSphere(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  cellPx: number,
  palette: PaletteColors,
  t: number,
  radiusCells: number,
  intensity: number,
  opacity: number
): void {
  const r = radiusCells * cellPx;

  ctx.save();
  ctx.globalAlpha = opacity * intensity;

  // Radial gradient fill
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  grad.addColorStop(0, palette.bg);
  grad.addColorStop(0.6, palette.glow);
  grad.addColorStop(1, "transparent");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Edge ring
  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = Math.max(2, cellPx * 0.05);
  ctx.stroke();

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Cone
// ---------------------------------------------------------------------------

export function drawCone(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  cellPx: number,
  palette: PaletteColors,
  t: number,
  lengthCells: number,
  angleDeg: number,
  direction: { dx: number; dy: number },
  intensity: number,
  opacity: number
): void {
  const length = lengthCells * cellPx;
  const halfAngle = (angleDeg / 2) * (Math.PI / 180);
  const dirAngle = Math.atan2(direction.dy, direction.dx);

  ctx.save();
  ctx.globalAlpha = opacity * intensity;

  // Cone wedge
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, length, dirAngle - halfAngle, dirAngle + halfAngle);
  ctx.closePath();

  // Gradient fill
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, length);
  grad.addColorStop(0, palette.primary);
  grad.addColorStop(0.5, palette.glow);
  grad.addColorStop(1, "transparent");
  ctx.fillStyle = grad;
  ctx.fill();

  // Edge
  ctx.strokeStyle = palette.secondary;
  ctx.lineWidth = Math.max(1.5, cellPx * 0.04);
  ctx.stroke();

  // Animated sweep line
  const sweepAngle = dirAngle - halfAngle + (halfAngle * 2) * ((t * 2) % 1);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(sweepAngle) * length, cy + Math.sin(sweepAngle) * length);
  ctx.strokeStyle = palette.secondary;
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = opacity * intensity * 0.5;
  ctx.stroke();

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Line (beam/projectile path)
// ---------------------------------------------------------------------------

export function drawLine(
  ctx: CanvasRenderingContext2D,
  cellPx: number,
  palette: PaletteColors,
  t: number,
  from: { x: number; y: number },
  to: { x: number; y: number },
  intensity: number,
  opacity: number
): void {
  const fx = (from.x + 0.5) * cellPx;
  const fy = (from.y + 0.5) * cellPx;
  const tx = (to.x + 0.5) * cellPx;
  const ty = (to.y + 0.5) * cellPx;

  ctx.save();
  ctx.globalAlpha = opacity * intensity;

  // Glow
  ctx.strokeStyle = palette.glow;
  ctx.lineWidth = cellPx * 0.25;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(fx, fy);
  ctx.lineTo(tx, ty);
  ctx.stroke();

  // Main beam
  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = Math.max(2, cellPx * 0.08);
  ctx.beginPath();
  ctx.moveTo(fx, fy);
  ctx.lineTo(tx, ty);
  ctx.stroke();

  // Traveling dot
  const dotT = (t * 3) % 1;
  const dx = fx + (tx - fx) * dotT;
  const dy = fy + (ty - fy) * dotT;
  ctx.fillStyle = palette.secondary;
  ctx.beginPath();
  ctx.arc(dx, dy, cellPx * 0.12, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Box (rectangular area)
// ---------------------------------------------------------------------------

export function drawBox(
  ctx: CanvasRenderingContext2D,
  cellPx: number,
  palette: PaletteColors,
  t: number,
  pos: { x: number; y: number },
  widthCells: number,
  heightCells: number,
  intensity: number,
  opacity: number
): void {
  const px = pos.x * cellPx;
  const py = pos.y * cellPx;
  const w = widthCells * cellPx;
  const h = heightCells * cellPx;

  ctx.save();
  ctx.globalAlpha = opacity * intensity;

  // Fill
  ctx.fillStyle = palette.bg;
  ctx.fillRect(px, py, w, h);

  // Animated border dash
  const dashOffset = t * cellPx * 2;
  ctx.setLineDash([cellPx * 0.2, cellPx * 0.15]);
  ctx.lineDashOffset = -dashOffset;
  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = Math.max(2, cellPx * 0.05);
  ctx.strokeRect(px, py, w, h);
  ctx.setLineDash([]);

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Point (single cell marker)
// ---------------------------------------------------------------------------

export function drawPoint(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  cellPx: number,
  palette: PaletteColors,
  t: number,
  intensity: number,
  opacity: number
): void {
  const r = cellPx * 0.35;

  ctx.save();
  ctx.globalAlpha = opacity * intensity;

  // Glow
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 1.5);
  grad.addColorStop(0, palette.primary);
  grad.addColorStop(0.5, palette.glow);
  grad.addColorStop(1, "transparent");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.5, 0, Math.PI * 2);
  ctx.fill();

  // Core
  ctx.fillStyle = palette.secondary;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Cylinder (ring on ground + vertical height indicator dashes)
// ---------------------------------------------------------------------------

export function drawCylinder(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  cellPx: number,
  palette: PaletteColors,
  t: number,
  radiusCells: number,
  heightCells: number,
  intensity: number,
  opacity: number
): void {
  // Draw as a ring with vertical hash marks to indicate height
  drawRing(ctx, cx, cy, cellPx, palette, t, radiusCells, intensity, opacity);

  if (heightCells > 0) {
    const r = radiusCells * cellPx;
    ctx.save();
    ctx.globalAlpha = opacity * intensity * 0.5;
    ctx.strokeStyle = palette.secondary;
    ctx.lineWidth = 1;

    // Draw small vertical tick marks around the ring to show height
    const tickCount = Math.min(8, Math.max(4, heightCells * 2));
    for (let i = 0; i < tickCount; i++) {
      const angle = (Math.PI * 2 * i) / tickCount + t * 0.3;
      const x1 = cx + Math.cos(angle) * r;
      const y1 = cy + Math.sin(angle) * r;
      const tickLen = Math.min(cellPx * 0.3, heightCells * cellPx * 0.1);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1, y1 - tickLen);
      ctx.stroke();
    }

    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Impact burst (expanding ring + radial spikes)
// ---------------------------------------------------------------------------

export function drawImpactBurst(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  cellPx: number,
  palette: PaletteColors,
  t: number,
  radiusCells: number,
  intensity: number,
  opacity: number
): void {
  const maxR = radiusCells * cellPx;
  const expandR = maxR * Math.min(1, t * 2);
  const fadeAlpha = Math.max(0, 1 - t);

  ctx.save();
  ctx.globalAlpha = opacity * intensity * fadeAlpha;

  // Expanding ring
  ctx.beginPath();
  ctx.arc(cx, cy, expandR, 0, Math.PI * 2);
  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = Math.max(2, cellPx * 0.08) * (1 - t * 0.5);
  ctx.stroke();

  // Radial spikes
  const spikeCount = 8;
  const spikeLen = maxR * 0.4 * (1 - t);
  ctx.strokeStyle = palette.secondary;
  ctx.lineWidth = Math.max(1, cellPx * 0.04);
  for (let i = 0; i < spikeCount; i++) {
    const angle = (Math.PI * 2 * i) / spikeCount;
    const inner = expandR * 0.8;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
    ctx.lineTo(cx + Math.cos(angle) * (inner + spikeLen), cy + Math.sin(angle) * (inner + spikeLen));
    ctx.stroke();
  }

  // Center flash
  if (t < 0.3) {
    const flashAlpha = (1 - t / 0.3);
    ctx.globalAlpha = opacity * intensity * fadeAlpha * flashAlpha;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, cellPx * 0.5);
    grad.addColorStop(0, palette.secondary);
    grad.addColorStop(1, "transparent");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, cellPx * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Teleport swirl (spiral + fade)
// ---------------------------------------------------------------------------

export function drawTeleportSwirl(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  cellPx: number,
  palette: PaletteColors,
  t: number,
  intensity: number,
  opacity: number
): void {
  const maxR = cellPx * 0.8;

  ctx.save();
  ctx.globalAlpha = opacity * intensity;

  // Spiral arms
  const arms = 3;
  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = Math.max(1.5, cellPx * 0.04);

  for (let a = 0; a < arms; a++) {
    const baseAngle = (Math.PI * 2 * a) / arms;
    ctx.beginPath();
    const steps = 30;
    for (let s = 0; s <= steps; s++) {
      const frac = s / steps;
      const angle = baseAngle + frac * Math.PI * 3 + t * Math.PI * 4;
      const r = frac * maxR;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.globalAlpha = opacity * intensity * (1 - t * 0.7);
    ctx.stroke();
  }

  // Center glow
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, cellPx * 0.4);
  grad.addColorStop(0, palette.secondary);
  grad.addColorStop(1, "transparent");
  ctx.fillStyle = grad;
  ctx.globalAlpha = opacity * intensity * (t < 0.5 ? t * 2 : 2 - t * 2);
  ctx.beginPath();
  ctx.arc(cx, cy, cellPx * 0.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Melee swing (swept arc + trailing afterimage)
// ---------------------------------------------------------------------------

export function drawMeleeSwing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  cellPx: number,
  palette: PaletteColors,
  t: number,
  direction: { dx: number; dy: number },
  intensity: number,
  opacity: number
): void {
  const dirAngle = Math.atan2(direction.dy, direction.dx);
  const swingArc = Math.PI * 0.8;
  const swingR = cellPx * 1.0;
  const progress = Math.min(1, t * 3);
  const fadeAlpha = Math.max(0, 1 - t * 1.5);

  ctx.save();
  ctx.globalAlpha = opacity * intensity * fadeAlpha;

  // Swept arc
  const startAngle = dirAngle - swingArc / 2;
  const currentSweep = swingArc * progress;

  ctx.beginPath();
  ctx.arc(cx, cy, swingR, startAngle, startAngle + currentSweep);
  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = Math.max(3, cellPx * 0.1);
  ctx.lineCap = "round";
  ctx.stroke();

  // Afterimage trail (thinner, more transparent)
  if (progress > 0.2) {
    ctx.globalAlpha = opacity * intensity * fadeAlpha * 0.4;
    ctx.beginPath();
    ctx.arc(cx, cy, swingR * 0.85, startAngle, startAngle + currentSweep * 0.7);
    ctx.strokeStyle = palette.secondary;
    ctx.lineWidth = Math.max(2, cellPx * 0.06);
    ctx.stroke();
  }

  ctx.restore();
}
