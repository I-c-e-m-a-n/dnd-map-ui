import type { Scene, Token, Wall } from "@dnd-map/shared";
import type { Ping } from "../store/map-store.js";

// ---------------------------------------------------------------------------
// Procedural token rendering (no external images)
// ---------------------------------------------------------------------------

const TOKEN_SHAPES = ["circle", "diamond", "square", "hex"] as const;

function shapeForIndex(idx: number): (typeof TOKEN_SHAPES)[number] {
  return TOKEN_SHAPES[idx % TOKEN_SHAPES.length];
}

function drawTokenShape(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  shape: (typeof TOKEN_SHAPES)[number]
) {
  ctx.beginPath();
  switch (shape) {
    case "circle":
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      break;
    case "square":
      ctx.rect(cx - r, cy - r, r * 2, r * 2);
      break;
    case "diamond":
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r, cy);
      ctx.closePath();
      break;
    case "hex": {
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i - Math.PI / 2;
        const px = cx + r * Math.cos(angle);
        const py = cy + r * Math.sin(angle);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// Main draw routine
// ---------------------------------------------------------------------------

export interface DrawOpts {
  scene: Scene;
  camera: { x: number; y: number; zoom: number };
  selectedTokenId: string | null;
  pings: Ping[];
  canvasWidth: number;
  canvasHeight: number;
}

export function drawScene(ctx: CanvasRenderingContext2D, opts: DrawOpts) {
  const { scene, camera, selectedTokenId, pings, canvasWidth, canvasHeight } = opts;
  const { grid } = scene;
  const cellPx = grid.cellPx;

  ctx.clearRect(0, 0, canvasWidth, canvasHeight);

  ctx.save();
  ctx.translate(camera.x, camera.y);
  ctx.scale(camera.zoom, camera.zoom);

  // -- Background --
  ctx.fillStyle = scene.bgColor;
  ctx.fillRect(0, 0, grid.cols * cellPx, grid.rows * cellPx);

  // -- Grid lines --
  ctx.strokeStyle = grid.color;
  ctx.lineWidth = 1;
  for (let c = 0; c <= grid.cols; c++) {
    ctx.beginPath();
    ctx.moveTo(c * cellPx, 0);
    ctx.lineTo(c * cellPx, grid.rows * cellPx);
    ctx.stroke();
  }
  for (let r = 0; r <= grid.rows; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * cellPx);
    ctx.lineTo(grid.cols * cellPx, r * cellPx);
    ctx.stroke();
  }

  // -- Walls --
  for (const wall of scene.walls) {
    drawWall(ctx, wall, cellPx);
  }

  // -- Tokens --
  scene.tokens.forEach((token, idx) => {
    if (!token.visible) return;
    drawToken(ctx, token, idx, cellPx, token.id === selectedTokenId);
  });

  // -- Pings --
  const now = Date.now();
  for (const ping of pings) {
    const age = (now - ping.ts) / 3000; // 0..1 over 3 seconds
    if (age > 1) continue;
    const alpha = 1 - age;
    const radius = 10 + age * 30;
    ctx.strokeStyle = `rgba(255, 215, 0, ${alpha})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(ping.x, ping.y, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = `rgba(255, 215, 0, ${alpha * 0.4})`;
    ctx.beginPath();
    ctx.arc(ping.x, ping.y, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawToken(
  ctx: CanvasRenderingContext2D,
  token: Token,
  idx: number,
  cellPx: number,
  selected: boolean
) {
  const cx = token.x + (token.width * cellPx) / 2;
  const cy = token.y + (token.height * cellPx) / 2;
  const r = (Math.min(token.width, token.height) * cellPx) / 2 - 4;
  const shape = shapeForIndex(idx);

  // Shadow
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = 6;
  ctx.shadowOffsetX = 2;
  ctx.shadowOffsetY = 2;

  // Fill
  ctx.fillStyle = token.color;
  drawTokenShape(ctx, cx, cy, r, shape);
  ctx.fill();

  // Reset shadow
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;

  // Border
  ctx.strokeStyle = selected ? "#ffd700" : "rgba(255,255,255,0.3)";
  ctx.lineWidth = selected ? 3 : 1.5;
  drawTokenShape(ctx, cx, cy, r, shape);
  ctx.stroke();

  // Selection ring
  if (selected) {
    ctx.strokeStyle = "rgba(255,215,0,0.4)";
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(cx, cy, r + 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Label
  const fontSize = Math.max(10, Math.min(14, r * 0.6));
  ctx.font = `bold ${fontSize}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#fff";
  ctx.fillText(token.label, cx, cy, r * 1.8);

  // First letter initial above shape (for small tokens)
  if (token.label.length > 6) {
    ctx.font = `bold ${r * 0.9}px sans-serif`;
    ctx.fillStyle = "rgba(255,255,255,0.15)";
    ctx.fillText(token.label[0], cx, cy);
  }
}

function drawWall(ctx: CanvasRenderingContext2D, wall: Wall, _cellPx: number) {
  ctx.strokeStyle =
    wall.wallType === "door"
      ? "#f39c12"
      : wall.wallType === "window"
        ? "#3498db"
        : "#e0e0e0";
  ctx.lineWidth = wall.wallType === "wall" ? 4 : 3;

  if (wall.wallType === "door" && wall.doorOpen) {
    ctx.setLineDash([6, 6]);
  }

  ctx.beginPath();
  ctx.moveTo(wall.x1, wall.y1);
  ctx.lineTo(wall.x2, wall.y2);
  ctx.stroke();

  ctx.setLineDash([]);
}
