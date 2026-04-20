/**
 * Procedural scenery icons — vector drawing helpers for map furniture.
 *
 * Each function draws into the provided context at (0,0) within a pxSize box.
 * No external images. All strokes/fills use the given color or default palette.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PatternOptions {
  /** Primary stroke/fill color. Default "#8b7355" (wood brown). */
  color?: string;
  /** Line width multiplier (1 = default proportional to size). */
  lineScale?: number;
}

// ---------------------------------------------------------------------------
// Crate
// ---------------------------------------------------------------------------

/**
 * Draws a simple wooden crate icon (top-down view: square with cross planks).
 */
export function drawCrate(
  ctx: CanvasRenderingContext2D,
  pxSize: number,
  options: PatternOptions = {}
): void {
  const { color = "#8b7355", lineScale = 1 } = options;
  const s = pxSize;
  const pad = s * 0.12;
  const lw = Math.max(1, s * 0.04 * lineScale);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color + "33"; // 20% alpha fill
  ctx.lineWidth = lw;
  ctx.lineJoin = "round";

  // Outer box
  const x0 = pad;
  const y0 = pad;
  const w = s - pad * 2;
  const h = s - pad * 2;
  ctx.fillRect(x0, y0, w, h);
  ctx.strokeRect(x0, y0, w, h);

  // Cross planks
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x0 + w, y0 + h);
  ctx.moveTo(x0 + w, y0);
  ctx.lineTo(x0, y0 + h);
  ctx.stroke();

  // Center nail
  const cx = s / 2;
  const cy = s / 2;
  ctx.beginPath();
  ctx.arc(cx, cy, lw * 1.2, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Pillar
// ---------------------------------------------------------------------------

/**
 * Draws a stone pillar icon (top-down view: circle with inner ring).
 */
export function drawPillar(
  ctx: CanvasRenderingContext2D,
  pxSize: number,
  options: PatternOptions = {}
): void {
  const { color = "#a0a0a0", lineScale = 1 } = options;
  const s = pxSize;
  const cx = s / 2;
  const cy = s / 2;
  const outerR = s * 0.38;
  const innerR = s * 0.22;
  const lw = Math.max(1, s * 0.04 * lineScale);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;

  // Outer circle (stone base)
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.fillStyle = color + "44";
  ctx.fill();
  ctx.stroke();

  // Inner circle (column top)
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.fillStyle = color + "88";
  ctx.fill();
  ctx.stroke();

  // Highlight dot
  ctx.beginPath();
  ctx.arc(cx - innerR * 0.3, cy - innerR * 0.3, innerR * 0.15, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff44";
  ctx.fill();

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Door
// ---------------------------------------------------------------------------

/**
 * Draws a door icon (top-down view: thick line with arc indicating swing).
 */
export function drawDoor(
  ctx: CanvasRenderingContext2D,
  pxSize: number,
  options: PatternOptions & { open?: boolean } = {}
): void {
  const { color = "#6b4423", lineScale = 1, open = false } = options;
  const s = pxSize;
  const lw = Math.max(2, s * 0.08 * lineScale);
  const pad = s * 0.15;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = "round";

  if (open) {
    // Door leaf (swung open — diagonal)
    ctx.beginPath();
    ctx.moveTo(pad, s / 2);
    ctx.lineTo(s / 2, pad);
    ctx.stroke();

    // Swing arc
    ctx.beginPath();
    ctx.arc(pad, s / 2, s / 2 - pad, -Math.PI / 2, 0, false);
    ctx.strokeStyle = color + "55";
    ctx.lineWidth = Math.max(1, lw * 0.4);
    ctx.setLineDash([s * 0.04, s * 0.04]);
    ctx.stroke();
    ctx.setLineDash([]);
  } else {
    // Closed door (horizontal thick line)
    ctx.beginPath();
    ctx.moveTo(pad, s / 2);
    ctx.lineTo(s - pad, s / 2);
    ctx.stroke();

    // Handle dot
    ctx.beginPath();
    ctx.arc(s * 0.65, s / 2, lw * 0.6, 0, Math.PI * 2);
    ctx.fillStyle = "#333333";
    ctx.fill();
  }

  // Wall stubs (top and bottom)
  ctx.strokeStyle = "#555555";
  ctx.lineWidth = Math.max(1, lw * 0.6);
  ctx.beginPath();
  ctx.moveTo(pad, pad);
  ctx.lineTo(pad, s / 2 - lw);
  ctx.moveTo(pad, s / 2 + lw);
  ctx.lineTo(pad, s - pad);
  ctx.moveTo(s - pad, pad);
  ctx.lineTo(s - pad, s / 2 - lw);
  ctx.moveTo(s - pad, s / 2 + lw);
  ctx.lineTo(s - pad, s - pad);
  ctx.stroke();

  ctx.restore();
}
