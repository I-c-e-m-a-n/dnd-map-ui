/**
 * FX Renderer — Draws all active effects onto a Canvas 2D context.
 *
 * Called once per frame from the render loop. The context should already
 * have the camera transform applied (pan + zoom). Effects are drawn in
 * the "world pixel" coordinate space.
 *
 * Effect positioning:
 *   - "world" anchor: uses anchor.pos directly
 *   - "token" anchor: looks up the token's current position from the store
 *
 * Animation:
 *   - Each effect's normalized time t = (now - createdAtServerMs) / ttlMs
 *   - For persistent effects (ttlMs=0), t cycles based on a 4-second period
 *   - t is used for pulsing, expanding, sweeping animations
 *
 * Performance:
 *   - No allocations per frame (reuse palette lookups)
 *   - Early-exit for effects on different z-slices
 *   - compositeOperation left as default (source-over) for most effects
 */

import type { MapEffect, Vec3, MapToken } from "../../store/map3dStore.js";
import { getPalette } from "./palettes.js";
import {
  drawRing,
  drawSphere,
  drawCone,
  drawLine,
  drawBox,
  drawPoint,
  drawCylinder,
  drawImpactBurst,
  drawTeleportSwirl,
  drawMeleeSwing,
} from "./primitives.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CYCLE_PERIOD_MS = 4000;

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Render all active effects onto the canvas context.
 *
 * @param ctx       - Canvas 2D context with camera transform already applied
 * @param effects   - Record of active effects (from store)
 * @param tokens    - Record of tokens by id (for token-anchored effects)
 * @param zSlice    - Current z-slice being viewed
 * @param cellPx    - Cell size in pixels
 * @param nowMs     - Current timestamp (performance.now() or Date.now())
 * @param serverTimeOffset - (Date.now() - serverTime) offset for sync; 0 if not calibrated
 */
export function renderEffects(
  ctx: CanvasRenderingContext2D,
  effects: Record<string, MapEffect>,
  tokens: Record<string, MapToken>,
  zSlice: number,
  cellPx: number,
  nowMs: number,
  serverTimeOffset: number
): void {
  const serverNow = nowMs - serverTimeOffset;

  for (const effect of Object.values(effects)) {
    // Resolve anchor position
    const pos = resolveAnchorPos(effect, tokens);
    if (!pos) continue;

    // Z-slice culling: only draw effects on or near the current z
    if (pos.z !== zSlice) continue;

    // Compute normalized animation time
    const age = serverNow - effect.timing.createdAtServerMs;
    let t: number;
    if (effect.timing.ttlMs > 0) {
      t = Math.max(0, Math.min(1, age / effect.timing.ttlMs));
    } else {
      // Persistent: cycle on CYCLE_PERIOD_MS
      t = (age % CYCLE_PERIOD_MS) / CYCLE_PERIOD_MS;
    }

    const palette = getPalette(effect.style.palette);
    const intensity = effect.style.intensity;
    const opacity = effect.style.opacity;

    // Center of the effect in world pixels
    const cx = (pos.x + 0.5) * cellPx;
    const cy = (pos.y + 0.5) * cellPx;

    // Dispatch to the appropriate primitive renderer
    drawEffect(ctx, effect, cx, cy, cellPx, palette, t, intensity, opacity);
  }
}

// ---------------------------------------------------------------------------
// Anchor resolution
// ---------------------------------------------------------------------------

function resolveAnchorPos(
  effect: MapEffect,
  tokens: Record<string, MapToken>
): Vec3 | null {
  if (effect.anchor.type === "token" && effect.anchor.tokenId) {
    const token = tokens[effect.anchor.tokenId];
    return token ? token.pos : null;
  }
  return effect.anchor.pos ?? null;
}

// ---------------------------------------------------------------------------
// Effect dispatch
// ---------------------------------------------------------------------------

function drawEffect(
  ctx: CanvasRenderingContext2D,
  effect: MapEffect,
  cx: number,
  cy: number,
  cellPx: number,
  palette: import("./palettes.js").PaletteColors,
  t: number,
  intensity: number,
  opacity: number
): void {
  const shape = effect.shape;

  switch (shape.type) {
    case "ring":
      drawRing(ctx, cx, cy, cellPx, palette, t, shape.radiusCells ?? 1, intensity, opacity);
      break;

    case "sphere":
      drawSphere(ctx, cx, cy, cellPx, palette, t, shape.radiusCells ?? 1, intensity, opacity);
      break;

    case "cone":
      drawCone(
        ctx, cx, cy, cellPx, palette, t,
        shape.lengthCells ?? 3,
        shape.angleDeg ?? 60,
        shape.direction ?? { dx: 1, dy: 0 },
        intensity, opacity
      );
      break;

    case "line":
      if (shape.from && shape.to) {
        drawLine(ctx, cellPx, palette, t, shape.from, shape.to, intensity, opacity);
      }
      break;

    case "box":
      drawBox(
        ctx, cellPx, palette, t,
        effect.anchor.pos ?? { x: 0, y: 0 },
        shape.widthCells ?? 1,
        shape.heightCells ?? 1,
        intensity, opacity
      );
      break;

    case "point":
      drawPoint(ctx, cx, cy, cellPx, palette, t, intensity, opacity);
      break;

    case "cylinder":
      drawCylinder(
        ctx, cx, cy, cellPx, palette, t,
        shape.radiusCells ?? 1,
        shape.heightCells ?? 1,
        intensity, opacity
      );
      break;

    default: {
      // For unknown shape types or kind-based dispatch:
      // Check effect.kind for special rendering
      switch (effect.kind) {
        case "impact_burst":
        case "impact":
          drawImpactBurst(ctx, cx, cy, cellPx, palette, t, shape.radiusCells ?? 1, intensity, opacity);
          break;
        case "teleport":
          drawTeleportSwirl(ctx, cx, cy, cellPx, palette, t, intensity, opacity);
          break;
        case "melee_swing":
        case "melee":
          drawMeleeSwing(ctx, cx, cy, cellPx, palette, t, shape.direction ?? { dx: 1, dy: 0 }, intensity, opacity);
          break;
        default:
          // Fallback: draw as a point marker
          drawPoint(ctx, cx, cy, cellPx, palette, t, intensity, opacity);
          break;
      }
    }
  }

  // Draw label if present
  if (effect.style.label) {
    ctx.save();
    ctx.globalAlpha = opacity * 0.9;
    ctx.fillStyle = palette.primary;
    ctx.font = `${Math.max(10, cellPx * 0.18)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(effect.style.label, cx, cy - (shape.radiusCells ?? 0.5) * cellPx - cellPx * 0.1);
    ctx.restore();
  }
}
