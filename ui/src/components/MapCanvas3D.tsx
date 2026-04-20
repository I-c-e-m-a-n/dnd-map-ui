/**
 * MapCanvas3D — Core canvas renderer for the 3D integer grid.
 *
 * Render layers (bottom to top):
 *   1. Background fill
 *   2. Terrain tiles (current z-slice) — colored per terrain type
 *   3. Grid lines (current z-slice) — cached on offscreen canvas
 *   4. Blocked cells (hatch overlay)
 *   5. Obstacles on current z-slice (colored boxes)
 *   6. Fog overlay (semi-transparent black on hidden cells)
 *   7. Ghost tokens from z±1 (low opacity)
 *   8. Tokens on current z-slice (dragged token hidden at origin during drag)
 *   9. Drag ghost (semi-transparent token at snap-target cell)
 *  10. Snap-back animation tokens (lerp 150ms on revert)
 *  11. Hover cell highlight
 *  12. Ping markers (animated rings)
 *
 * Interactions:
 *   - Click: select/deselect token
 *   - Drag token: live snap preview ghost at target cell
 *   - Drop: send MOVE_TOKEN intent → optimistic move → ACK reconcile
 *   - Reject: snap-back animation (lerp 150ms) + error toast
 *   - Pan: drag on empty space
 *   - Zoom: mouse wheel with fixed-point
 *
 * Camera: pan/zoom via pointer drag + wheel.
 * Resize: tracks container size × devicePixelRatio for sharp rendering.
 * Render: continuous requestAnimationFrame loop (animations require it).
 */

import { useRef, useEffect, useCallback, useMemo, forwardRef, useImperativeHandle } from "react";
import { useMap3dStore, cellKey, idx, type Vec3, type MapToken, type Obstacle, type MapEffect } from "../store/map3dStore.js";
import { renderEffects } from "../lib/fx/renderer.js";
import { renderTokenToCanvas, type TokenLike } from "../lib/tokenArt.js";
import {
  screenToWorld,
  snapToCell,
  panCamera,
  zoomCamera,
  visibleCellRange,
  DEFAULT_CAMERA,
  type Camera,
} from "../lib/mapCamera.js";
import type { McpClient } from "../lib/mcpClient.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const BG_COLOR = "#1a1a2e";
const GRID_COLOR = "rgba(255,255,255,0.08)";
const GRID_BORDER_COLOR = "rgba(255,255,255,0.2)";
const BLOCKED_COLOR = "rgba(40,20,20,0.6)";
const BLOCKED_HATCH_COLOR = "rgba(255,60,60,0.18)";
const HOVER_COLOR = "rgba(255,255,255,0.12)";
const DRAG_GHOST_OPACITY = 0.45;
const GHOST_Z_OPACITY = 0.25;
const SNAPBACK_DURATION_MS = 150;
const FOG_COLOR = "rgba(0,0,0,0.7)";
const OBSTACLE_BORDER_COLOR = "rgba(180,140,60,0.8)";
const OBSTACLE_FILL_COLOR = "rgba(120,80,30,0.35)";
const PING_RING_COLORS: Record<string, string> = {
  default: "rgba(100,200,255,0.9)",
  danger: "rgba(255,80,80,0.9)",
  info: "rgba(80,255,120,0.9)",
};

/**
 * Terrain color palette — index 0 is "default" (no fill, transparent).
 * Indices 1-15 are usable terrain types.
 */
export const TERRAIN_COLORS: string[] = [
  "transparent",        // 0: default/void — no fill
  "#3a5f3a",            // 1: grass
  "#8B7355",            // 2: dirt
  "#4682B4",            // 3: water
  "#808080",            // 4: stone
  "#F4E0B0",            // 5: sand
  "#2F4F2F",            // 6: forest
  "#8B0000",            // 7: lava
  "#E8E8E8",            // 8: ice/snow
  "#654321",            // 9: wood
  "#4B0082",            // 10: magic/arcane
  "#2E2E2E",            // 11: void/dark
  "#DAA520",            // 12: gold/treasure
  "#B0C4DE",            // 13: marble
  "#556B2F",            // 14: swamp
  "#FF6347",            // 15: fire
];

export const TERRAIN_LABELS: string[] = [
  "Default", "Grass", "Dirt", "Water", "Stone", "Sand", "Forest",
  "Lava", "Ice", "Wood", "Arcane", "Dark", "Gold", "Marble", "Swamp", "Fire",
];

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface MapCanvas3DProps {
  /** MCP client for sending intents. If null, moves are local-only. */
  mcpClient?: McpClient | null;
}

/** Imperative handle exposed via ref for external camera control. */
export interface MapCanvas3DHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  resetCamera: () => void;
}

// ---------------------------------------------------------------------------
// Grid cache (offscreen canvas for grid lines)
// ---------------------------------------------------------------------------

interface GridCache {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
  cellPx: number;
}

function buildGridCache(w: number, h: number, cellPx: number): GridCache {
  const canvas = document.createElement("canvas");
  canvas.width = w * cellPx;
  canvas.height = h * cellPx;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { canvas, w, h, cellPx };

  ctx.strokeStyle = GRID_COLOR;
  ctx.lineWidth = 1;

  // Vertical lines
  for (let x = 0; x <= w; x++) {
    const px = x * cellPx;
    ctx.beginPath();
    ctx.moveTo(px + 0.5, 0);
    ctx.lineTo(px + 0.5, h * cellPx);
    ctx.stroke();
  }

  // Horizontal lines
  for (let y = 0; y <= h; y++) {
    const py = y * cellPx;
    ctx.beginPath();
    ctx.moveTo(0, py + 0.5);
    ctx.lineTo(w * cellPx, py + 0.5);
    ctx.stroke();
  }

  // Outer border (slightly brighter)
  ctx.strokeStyle = GRID_BORDER_COLOR;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(0, 0, w * cellPx, h * cellPx);

  return { canvas, w, h, cellPx };
}

// ---------------------------------------------------------------------------
// Drawing helpers
// ---------------------------------------------------------------------------

function drawBlocked(
  ctx: CanvasRenderingContext2D,
  blocked: Set<string>,
  z: number,
  cellPx: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): void {
  for (let cx = x0; cx <= x1; cx++) {
    for (let cy = y0; cy <= y1; cy++) {
      if (!blocked.has(cellKey(cx, cy, z))) continue;
      const px = cx * cellPx;
      const py = cy * cellPx;

      // Dark overlay
      ctx.fillStyle = BLOCKED_COLOR;
      ctx.fillRect(px, py, cellPx, cellPx);

      // Hatch pattern (diagonal lines)
      ctx.save();
      ctx.strokeStyle = BLOCKED_HATCH_COLOR;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const step = Math.max(6, cellPx * 0.12);
      for (let d = -cellPx; d < cellPx * 2; d += step) {
        ctx.moveTo(px + d, py);
        ctx.lineTo(px + d + cellPx, py + cellPx);
      }
      ctx.stroke();
      ctx.restore();
    }
  }
}

function drawTerrain(
  ctx: CanvasRenderingContext2D,
  terrain: Uint8Array,
  meta: { w: number; h: number },
  z: number,
  cellPx: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): void {
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      const ti = idx(cx, cy, z, meta.w, meta.h);
      const t = terrain[ti];
      if (t === 0 || t >= TERRAIN_COLORS.length) continue;
      ctx.fillStyle = TERRAIN_COLORS[t];
      ctx.fillRect(cx * cellPx, cy * cellPx, cellPx, cellPx);
    }
  }
}

function drawFogOverlay(
  ctx: CanvasRenderingContext2D,
  fog: Uint8Array,
  meta: { w: number; h: number },
  z: number,
  cellPx: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): void {
  ctx.fillStyle = FOG_COLOR;
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      const fi = idx(cx, cy, z, meta.w, meta.h);
      if (fog[fi] === 0) {
        ctx.fillRect(cx * cellPx, cy * cellPx, cellPx, cellPx);
      }
    }
  }
}

function drawObstacles(
  ctx: CanvasRenderingContext2D,
  obstacles: Record<string, Obstacle>,
  z: number,
  cellPx: number,
  selectedObstacleId: string | null
): void {
  for (const obs of Object.values(obstacles)) {
    // Only draw obstacles that overlap current z-slice
    if (z < obs.pos.z || z >= obs.pos.z + obs.size.d) continue;
    const px = obs.pos.x * cellPx;
    const py = obs.pos.y * cellPx;
    const pw = obs.size.w * cellPx;
    const ph = obs.size.h * cellPx;

    ctx.fillStyle = OBSTACLE_FILL_COLOR;
    ctx.fillRect(px, py, pw, ph);

    const isSelected = obs.id === selectedObstacleId;
    ctx.strokeStyle = isSelected ? "rgba(96,165,250,0.9)" : OBSTACLE_BORDER_COLOR;
    ctx.lineWidth = isSelected ? 3 : 2;
    ctx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);

    if (isSelected) {
      // Draw selection handles at corners
      const hs = 5;
      ctx.fillStyle = "rgba(96,165,250,0.9)";
      ctx.fillRect(px - hs / 2, py - hs / 2, hs, hs);
      ctx.fillRect(px + pw - hs / 2, py - hs / 2, hs, hs);
      ctx.fillRect(px - hs / 2, py + ph - hs / 2, hs, hs);
      ctx.fillRect(px + pw - hs / 2, py + ph - hs / 2, hs, hs);
    }
  }
}

function drawPings(
  ctx: CanvasRenderingContext2D,
  pings: Array<{ at: Vec3; style: string; ts: number }>,
  z: number,
  cellPx: number,
  nowMs: number
): void {
  for (const p of pings) {
    if (p.at.z !== z) continue;
    const age = nowMs - p.ts;
    const progress = Math.min(1, age / 3000);
    const alpha = 1 - progress;
    if (alpha <= 0) continue;

    const cx = (p.at.x + 0.5) * cellPx;
    const cy = (p.at.y + 0.5) * cellPx;
    const maxR = cellPx * 1.2;
    const r = cellPx * 0.3 + maxR * progress;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = PING_RING_COLORS[p.style] ?? PING_RING_COLORS.default;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    // Inner dot
    if (progress < 0.5) {
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.arc(cx, cy, cellPx * 0.15, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawHoverCell(
  ctx: CanvasRenderingContext2D,
  hover: Vec3 | null,
  z: number,
  cellPx: number
): void {
  if (!hover || hover.z !== z) return;
  ctx.fillStyle = HOVER_COLOR;
  ctx.fillRect(hover.x * cellPx, hover.y * cellPx, cellPx, cellPx);
}

/**
 * Draw a token at a specific world pixel position (fractional for animations).
 */
function drawTokenAt(
  ctx: CanvasRenderingContext2D,
  token: MapToken,
  worldX: number,
  worldY: number,
  cellPx: number,
  selected: boolean,
  opacity: number
): void {
  const size = Math.round(cellPx * 0.9);
  const offset = (cellPx - size) / 2;
  const px = worldX + offset;
  const py = worldY + offset;

  ctx.save();
  if (opacity < 1) ctx.globalAlpha = opacity;

  const offscreen = document.createElement("canvas");
  offscreen.width = size;
  offscreen.height = size;
  const offCtx = offscreen.getContext("2d");
  if (offCtx) {
    const tokenLike: TokenLike = {
      name: token.name,
      color: token.color,
      fly: token.fly,
    };
    renderTokenToCanvas(offCtx, tokenLike, size, { selected });
    ctx.drawImage(offscreen, px, py, size, size);
  }

  ctx.restore();
}

/**
 * Draw a token at its grid cell position.
 */
function drawTokenOnCanvas(
  ctx: CanvasRenderingContext2D,
  token: MapToken,
  cellPx: number,
  selected: boolean,
  opacity: number
): void {
  drawTokenAt(ctx, token, token.pos.x * cellPx, token.pos.y * cellPx, cellPx, selected, opacity);
}

// ---------------------------------------------------------------------------
// Snap-back animation state
// ---------------------------------------------------------------------------

interface SnapbackAnim {
  tokenId: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  startMs: number;
  durationMs: number;
}

// ---------------------------------------------------------------------------
// Drag state
// ---------------------------------------------------------------------------

interface TokenDrag {
  tokenId: string;
  originCell: { cx: number; cy: number };
  currentCell: { cx: number; cy: number };
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export const MapCanvas3D = forwardRef<MapCanvas3DHandle, MapCanvas3DProps>(function MapCanvas3D({ mcpClient }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const cameraRef = useRef<Camera>({ ...DEFAULT_CAMERA });
  const gridCacheRef = useRef<GridCache | null>(null);
  const rafRef = useRef<number>(0);
  const dprRef = useRef<number>(1);

  // Drag state: pan or token drag
  const panDragRef = useRef<{ startX: number; startY: number } | null>(null);
  const tokenDragRef = useRef<TokenDrag | null>(null);

  // Paint-drag state: tracks cells painted during a terrain/fog drag
  // pendingCells accumulates cells for batch dispatch on a 50ms flush timer
  const paintDragRef = useRef<{
    cells: Set<string>;
    pendingCells: { x: number; y: number }[];
    tool: string;
    flushTimer: ReturnType<typeof setTimeout> | null;
  } | null>(null);

  // Snap-back animations (concurrent, keyed by tokenId)
  const snapbacksRef = useRef<Map<string, SnapbackAnim>>(new Map());

  // ---------------------------------------------------------------------------
  // Store selectors
  // ---------------------------------------------------------------------------
  const meta = useMap3dStore((s) => s.meta);
  const zSlice = useMap3dStore((s) => s.zSlice);
  const cellSizePx = useMap3dStore((s) => s.cellSizePx);
  const gridOn = useMap3dStore((s) => s.gridOn);
  const byId = useMap3dStore((s) => s.byId);
  const order = useMap3dStore((s) => s.order);
  const selectedId = useMap3dStore((s) => s.selectedId);
  const blocked = useMap3dStore((s) => s.blocked);
  const terrain = useMap3dStore((s) => s.terrain);
  const fog = useMap3dStore((s) => s.fog);
  const obstacles = useMap3dStore((s) => s.obstacles);
  const pings = useMap3dStore((s) => s.pings);
  const effects = useMap3dStore((s) => s.effects);
  const hoverCell = useMap3dStore((s) => s.hoverCell);
  const activeTool = useMap3dStore((s) => s.activeTool);
  const selectedTerrainType = useMap3dStore((s) => s.selectedTerrainType);
  const selectedObstacleId = useMap3dStore((s) => s.selectedObstacleId);
  const fogReveal = useMap3dStore((s) => s.fogReveal);
  const selectToken = useMap3dStore((s) => s.selectToken);
  const selectObstacle = useMap3dStore((s) => s.selectObstacle);
  const setHoverCell = useMap3dStore((s) => s.setHoverCell);
  const optimisticMove = useMap3dStore((s) => s.optimisticMove);
  const finalizeMove = useMap3dStore((s) => s.finalizeMove);
  const revertMove = useMap3dStore((s) => s.revertMove);
  const showToast = useMap3dStore((s) => s.showToast);

  // ---------------------------------------------------------------------------
  // Derived: tokens split by z-slice
  // ---------------------------------------------------------------------------
  const { currentTokens, ghostTokens } = useMemo(() => {
    const current: MapToken[] = [];
    const ghosts: MapToken[] = [];
    for (const id of order) {
      const t = byId[id];
      if (!t) continue;
      if (t.pos.z === zSlice) {
        current.push(t);
      } else if (Math.abs(t.pos.z - zSlice) === 1) {
        ghosts.push(t);
      }
    }
    return { currentTokens: current, ghostTokens: ghosts };
  }, [byId, order, zSlice]);

  // ---------------------------------------------------------------------------
  // Grid cache invalidation
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (meta.w > 0 && meta.h > 0) {
      gridCacheRef.current = buildGridCache(meta.w, meta.h, cellSizePx);
    }
  }, [meta.w, meta.h, cellSizePx]);

  // ---------------------------------------------------------------------------
  // Canvas resize
  // ---------------------------------------------------------------------------
  const resize = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const dpr = window.devicePixelRatio || 1;
    dprRef.current = dpr;
    const rect = container.getBoundingClientRect();
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;
  }, []);

  useEffect(() => {
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [resize]);

  // ---------------------------------------------------------------------------
  // Render loop (continuous — needed for snap-back animations)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const draw = () => {
      const dpr = dprRef.current;
      const rect = container.getBoundingClientRect();
      const cw = rect.width;
      const ch = rect.height;
      const cam = cameraRef.current;
      const cellPx = cellSizePx;
      const nowMs = performance.now();
      const drag = tokenDragRef.current;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // -- 1. Background -------------------------------------------------------
      ctx.fillStyle = BG_COLOR;
      ctx.fillRect(0, 0, cw, ch);

      // -- Apply camera transform -----------------------------------------------
      ctx.translate(cam.panX, cam.panY);
      ctx.scale(cam.zoom, cam.zoom);

      const vr = visibleCellRange(cam, cw, ch, cellPx, meta.w, meta.h);

      // -- 2. Terrain tiles -------------------------------------------------------
      if (terrain.length > 0) {
        drawTerrain(ctx, terrain, meta, zSlice, cellPx, vr.x0, vr.y0, vr.x1, vr.y1);
      }

      // -- 3. Grid lines (from cache) -------------------------------------------
      if (gridOn && gridCacheRef.current) {
        ctx.drawImage(gridCacheRef.current.canvas, 0, 0);
      }

      // -- 4. Blocked cells ------------------------------------------------------
      drawBlocked(ctx, blocked, zSlice, cellPx, vr.x0, vr.y0, vr.x1, vr.y1);

      // -- 5. Obstacles -----------------------------------------------------------
      drawObstacles(ctx, obstacles, zSlice, cellPx, selectedObstacleId);

      // -- 6. Fog overlay ---------------------------------------------------------
      if (fog.length > 0) {
        drawFogOverlay(ctx, fog, meta, zSlice, cellPx, vr.x0, vr.y0, vr.x1, vr.y1);
      }

      // -- 6b. Effects (ground overlays) ----------------------------------------
      renderEffects(ctx, effects, byId, zSlice, cellPx, Date.now(), 0);

      // -- 7. Ghost tokens (z±1) ------------------------------------------------
      for (const gt of ghostTokens) {
        drawTokenOnCanvas(ctx, gt, cellPx, false, GHOST_Z_OPACITY);
      }

      // -- 5. Current tokens (skip dragged token at original position) ----------
      for (const t of currentTokens) {
        if (drag && t.id === drag.tokenId) continue;

        // Check if this token has a snap-back animation in progress
        const anim = snapbacksRef.current.get(t.id);
        if (anim) {
          const elapsed = nowMs - anim.startMs;
          const progress = Math.min(1, elapsed / anim.durationMs);
          // Ease-out cubic
          const eased = 1 - Math.pow(1 - progress, 3);
          const ax = anim.fromX + (anim.toX - anim.fromX) * eased;
          const ay = anim.fromY + (anim.toY - anim.fromY) * eased;
          drawTokenAt(ctx, t, ax, ay, cellPx, t.id === selectedId, 1);
          if (progress >= 1) {
            snapbacksRef.current.delete(t.id);
          }
        } else {
          drawTokenOnCanvas(ctx, t, cellPx, t.id === selectedId, 1);
        }
      }

      // -- 6. Drag ghost (semi-transparent token at target cell) ----------------
      if (drag) {
        const draggedToken = byId[drag.tokenId];
        if (draggedToken) {
          // Draw ghost at target cell
          drawTokenAt(
            ctx,
            draggedToken,
            drag.currentCell.cx * cellPx,
            drag.currentCell.cy * cellPx,
            cellPx,
            true,
            DRAG_GHOST_OPACITY
          );
          // Draw faded original at origin cell
          drawTokenAt(
            ctx,
            draggedToken,
            drag.originCell.cx * cellPx,
            drag.originCell.cy * cellPx,
            cellPx,
            false,
            0.3
          );
        }
      }

      // -- 11. Hover cell highlight -----------------------------------------------
      drawHoverCell(ctx, hoverCell, zSlice, cellPx);

      // -- 12. Ping markers -------------------------------------------------------
      drawPings(ctx, pings, zSlice, cellPx, nowMs);

      ctx.restore();

      rafRef.current = requestAnimationFrame(draw);
    };

    rafRef.current = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafRef.current);
  }, [
    meta.w, meta.h, cellSizePx, gridOn, zSlice,
    blocked, terrain, fog, obstacles, pings, effects, selectedObstacleId,
    currentTokens, ghostTokens, byId,
    selectedId, hoverCell,
  ]);

  // ---------------------------------------------------------------------------
  // Screen → world helper
  // ---------------------------------------------------------------------------
  const toWorld = useCallback(
    (clientX: number, clientY: number) => {
      const container = containerRef.current;
      if (!container) return { x: 0, y: 0 };
      const rect = container.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      return screenToWorld(cameraRef.current, sx, sy);
    },
    []
  );

  // ---------------------------------------------------------------------------
  // Hit-test: find token at world coordinate on current z
  // ---------------------------------------------------------------------------
  const hitTestToken = useCallback(
    (wx: number, wy: number): string | null => {
      const cellPx = cellSizePx;
      for (let i = currentTokens.length - 1; i >= 0; i--) {
        const t = currentTokens[i];
        const tcx = t.pos.x * cellPx + cellPx / 2;
        const tcy = t.pos.y * cellPx + cellPx / 2;
        const r = cellPx * 0.42;
        const dx = wx - tcx;
        const dy = wy - tcy;
        if (dx * dx + dy * dy <= r * r) return t.id;
      }
      return null;
    },
    [currentTokens, cellSizePx]
  );

  // ---------------------------------------------------------------------------
  // Move intent dispatch + reconciliation
  // ---------------------------------------------------------------------------
  const dispatchMoveIntent = useCallback(
    (tokenId: string, from: Vec3, toCell: { cx: number; cy: number }) => {
      const to: Vec3 = { x: toCell.cx, y: toCell.cy, z: zSlice };

      if (!mcpClient) {
        // No MCP client — apply optimistic move and auto-finalize (local-only mode)
        const localOpId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        optimisticMove(tokenId, to, localOpId);
        finalizeMove(localOpId);
        return;
      }

      const { opId, promise } = mcpClient.sendIntent("MOVE_TOKEN", {
        tokenId,
        to: { x: to.x, y: to.y, z: to.z },
      });

      if (!opId) {
        // sendIntent returned empty opId — not connected or backpressure
        promise.catch((err: Error) => {
          showToast("error", err.message);
        });
        return;
      }

      // Apply optimistic move immediately
      optimisticMove(tokenId, to, opId);

      // Handle ACK result
      promise
        .then((ack) => {
          if (ack.accepted) {
            finalizeMove(opId);
          } else {
            // Server rejected — revert with snap-back animation
            revertMove(opId);
            const reason = ack.reason ?? "Move rejected";
            showToast("error", `Move rejected: ${reason}`);

            // Start snap-back animation from target back to origin
            const cellPx = useMap3dStore.getState().cellSizePx;
            snapbacksRef.current.set(tokenId, {
              tokenId,
              fromX: to.x * cellPx,
              fromY: to.y * cellPx,
              toX: from.x * cellPx,
              toY: from.y * cellPx,
              startMs: performance.now(),
              durationMs: SNAPBACK_DURATION_MS,
            });
          }
        })
        .catch((err: Error) => {
          // Network error or timeout — revert
          revertMove(opId);
          showToast("error", `Move failed: ${err.message}`);

          const cellPx = useMap3dStore.getState().cellSizePx;
          snapbacksRef.current.set(tokenId, {
            tokenId,
            fromX: to.x * cellPx,
            fromY: to.y * cellPx,
            toX: from.x * cellPx,
            toY: from.y * cellPx,
            startMs: performance.now(),
            durationMs: SNAPBACK_DURATION_MS,
          });
        });
    },
    [mcpClient, zSlice, optimisticMove, finalizeMove, revertMove, showToast]
  );

  // ---------------------------------------------------------------------------
  // Pointer handlers
  // ---------------------------------------------------------------------------
  // ---------------------------------------------------------------------------
  // Tool-specific intent dispatch helpers
  // ---------------------------------------------------------------------------
  const dispatchTerrainPaint = useCallback(
    (cells: { x: number; y: number }[]) => {
      if (!mcpClient || cells.length === 0) return;
      mcpClient.sendIntent("PAINT_TERRAIN", {
        z: zSlice,
        terrainType: selectedTerrainType,
        mode: "brush",
        cells,
      });
    },
    [mcpClient, zSlice, selectedTerrainType]
  );

  const dispatchFogPaint = useCallback(
    (cells: { x: number; y: number }[]) => {
      if (!mcpClient || cells.length === 0) return;
      mcpClient.sendIntent("FOG_PAINT", {
        z: zSlice,
        visibility: fogReveal ? "reveal" : "hide",
        mode: "brush",
        cells,
      });
    },
    [mcpClient, zSlice, fogReveal]
  );

  /** Flush pending paint cells as a single batched intent. */
  const flushPaintBatch = useCallback(() => {
    const drag = paintDragRef.current;
    if (!drag || drag.pendingCells.length === 0) return;
    const batch = drag.pendingCells.splice(0);
    if (drag.tool === "terrain") {
      dispatchTerrainPaint(batch);
    } else if (drag.tool === "fog") {
      dispatchFogPaint(batch);
    }
  }, [dispatchTerrainPaint, dispatchFogPaint]);

  /** Schedule a flush timer if not already running. */
  const schedulePaintFlush = useCallback(() => {
    const drag = paintDragRef.current;
    if (!drag || drag.flushTimer) return;
    drag.flushTimer = setTimeout(() => {
      if (paintDragRef.current) paintDragRef.current.flushTimer = null;
      flushPaintBatch();
    }, 50);
  }, [flushPaintBatch]);

  const dispatchPing = useCallback(
    (cx: number, cy: number) => {
      if (!mcpClient) return;
      mcpClient.sendIntent("PING_CELL", {
        cell: { x: cx, y: cy, z: zSlice },
        style: "default",
      });
    },
    [mcpClient, zSlice]
  );

  const dispatchBlock = useCallback(
    (cx: number, cy: number) => {
      if (!mcpClient) return;
      const key = cellKey(cx, cy, zSlice);
      if (blocked.has(key)) {
        mcpClient.sendIntent("CLEAR_BLOCK", { x: cx, y: cy, z: zSlice });
      } else {
        mcpClient.sendIntent("CREATE_BLOCK", { x: cx, y: cy, z: zSlice });
      }
    },
    [mcpClient, zSlice, blocked]
  );

  const dispatchObstacleAdd = useCallback(
    (cx: number, cy: number) => {
      if (!mcpClient) return;
      mcpClient.sendIntent("CREATE_OBSTACLE", {
        pos: { x: cx, y: cy, z: zSlice },
        size: { w: 1, h: 1, d: 1 },
        kind: "wall",
      });
    },
    [mcpClient, zSlice]
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      const { x: wx, y: wy } = toWorld(e.clientX, e.clientY);
      const cell = snapToCell(wx, wy, cellSizePx);
      const inBounds = cell.cx >= 0 && cell.cx < meta.w && cell.cy >= 0 && cell.cy < meta.h;

      switch (activeTool) {
        case "select": {
          const hitId = hitTestToken(wx, wy);
          if (hitId) {
            selectToken(hitId);
            const token = byId[hitId];
            if (token) {
              const c = { cx: token.pos.x, cy: token.pos.y };
              tokenDragRef.current = {
                tokenId: hitId,
                originCell: { ...c },
                currentCell: { ...c },
              };
            }
          } else {
            selectToken(null);
            panDragRef.current = { startX: e.clientX, startY: e.clientY };
          }
          break;
        }
        case "terrain":
          if (inBounds) {
            const key = `${cell.cx},${cell.cy}`;
            paintDragRef.current = {
              cells: new Set([key]),
              pendingCells: [{ x: cell.cx, y: cell.cy }],
              tool: "terrain",
              flushTimer: null,
            };
            schedulePaintFlush();
          }
          break;
        case "fog":
          if (inBounds) {
            const key = `${cell.cx},${cell.cy}`;
            paintDragRef.current = {
              cells: new Set([key]),
              pendingCells: [{ x: cell.cx, y: cell.cy }],
              tool: "fog",
              flushTimer: null,
            };
            schedulePaintFlush();
          }
          break;
        case "block":
          if (inBounds) dispatchBlock(cell.cx, cell.cy);
          break;
        case "obstacle_add":
          if (inBounds) dispatchObstacleAdd(cell.cx, cell.cy);
          break;
        case "obstacle_edit": {
          // Hit-test obstacles at the clicked cell
          if (inBounds) {
            const hitObs = Object.values(obstacles).find((obs) =>
              cell.cx >= obs.pos.x && cell.cx < obs.pos.x + obs.size.w &&
              cell.cy >= obs.pos.y && cell.cy < obs.pos.y + obs.size.h &&
              zSlice >= obs.pos.z && zSlice < obs.pos.z + obs.size.d
            );
            selectObstacle(hitObs?.id ?? null);
          } else {
            selectObstacle(null);
          }
          break;
        }
        case "ping":
          if (inBounds) dispatchPing(cell.cx, cell.cy);
          break;
        case "fx_place":
          if (inBounds && mcpClient) {
            mcpClient.sendIntent("CREATE_EFFECT", {
              kind: "spell_sphere",
              anchor: { type: "world", pos: { x: cell.cx, y: cell.cy, z: zSlice } },
              shape: { type: "sphere", radiusCells: 3 },
              style: { palette: "fire", intensity: 0.8, opacity: 0.6 },
              ttlMs: 5000,
            });
          }
          break;
        default:
          panDragRef.current = { startX: e.clientX, startY: e.clientY };
          break;
      }

      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    [activeTool, toWorld, cellSizePx, meta.w, meta.h, hitTestToken, selectToken, selectObstacle, byId, obstacles, zSlice,
     schedulePaintFlush, dispatchBlock, dispatchObstacleAdd, dispatchPing, mcpClient]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const { x: wx, y: wy } = toWorld(e.clientX, e.clientY);
      const cell = snapToCell(wx, wy, cellSizePx);

      // Update hover cell
      if (cell.cx >= 0 && cell.cx < meta.w && cell.cy >= 0 && cell.cy < meta.h) {
        setHoverCell({ x: cell.cx, y: cell.cy, z: zSlice });
      } else {
        setHoverCell(null);
      }

      // Token drag — update snap target cell
      if (tokenDragRef.current) {
        tokenDragRef.current.currentCell = { cx: cell.cx, cy: cell.cy };
        return;
      }

      // Paint drag — accumulate cells into batch buffer
      if (paintDragRef.current && cell.cx >= 0 && cell.cx < meta.w && cell.cy >= 0 && cell.cy < meta.h) {
        const key = `${cell.cx},${cell.cy}`;
        if (!paintDragRef.current.cells.has(key)) {
          paintDragRef.current.cells.add(key);
          paintDragRef.current.pendingCells.push({ x: cell.cx, y: cell.cy });
          schedulePaintFlush();
        }
        return;
      }

      // Pan drag
      if (panDragRef.current) {
        const dx = e.clientX - panDragRef.current.startX;
        const dy = e.clientY - panDragRef.current.startY;
        cameraRef.current = panCamera(cameraRef.current, dx, dy);
        panDragRef.current.startX = e.clientX;
        panDragRef.current.startY = e.clientY;
      }
    },
    [toWorld, cellSizePx, meta.w, meta.h, zSlice, setHoverCell, schedulePaintFlush]
  );

  const onPointerUp = useCallback(
    (_e: React.PointerEvent) => {
      const drag = tokenDragRef.current;

      if (drag) {
        const { originCell, currentCell, tokenId } = drag;
        const token = byId[tokenId];

        // Only dispatch if the cell actually changed
        if (
          token &&
          (currentCell.cx !== originCell.cx || currentCell.cy !== originCell.cy)
        ) {
          dispatchMoveIntent(tokenId, token.pos, currentCell);
        }

        tokenDragRef.current = null;
      }

      // End paint drag — flush remaining pending cells
      if (paintDragRef.current) {
        if (paintDragRef.current.flushTimer) {
          clearTimeout(paintDragRef.current.flushTimer);
        }
        flushPaintBatch();
        paintDragRef.current = null;
      }

      panDragRef.current = null;
    },
    [byId, dispatchMoveIntent, flushPaintBatch]
  );

  const onWheel = useCallback(
    (e: React.WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      cameraRef.current = zoomCamera(cameraRef.current, factor, cx, cy);
    },
    []
  );

  // ---------------------------------------------------------------------------
  // Cursor style
  // ---------------------------------------------------------------------------
  const cursor = useMemo(() => {
    if (tokenDragRef.current) return "grabbing";
    switch (activeTool) {
      case "ping": return "crosshair";
      case "fx_place": return "crosshair";
      case "token_add": return "cell";
      case "block": return "cell";
      case "terrain": return "crosshair";
      case "fog": return "crosshair";
      case "obstacle_add": return "cell";
      case "obstacle_edit": return "pointer";
      default: return "default";
    }
  }, [activeTool]);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  // ---------------------------------------------------------------------------
  // Imperative handle for external camera control
  // ---------------------------------------------------------------------------
  useImperativeHandle(ref, () => ({
    zoomIn() {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      cameraRef.current = zoomCamera(cameraRef.current, 1.25, rect.width / 2, rect.height / 2);
    },
    zoomOut() {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      cameraRef.current = zoomCamera(cameraRef.current, 1 / 1.25, rect.width / 2, rect.height / 2);
    },
    resetCamera() {
      cameraRef.current = { ...DEFAULT_CAMERA };
    },
  }), []);

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 overflow-hidden"
      style={{ cursor }}
    >
      <canvas
        ref={canvasRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onWheel={onWheel}
        className="block touch-none"
      />
    </div>
  );
});
