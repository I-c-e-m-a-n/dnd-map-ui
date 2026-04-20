/**
 * Camera math for the 3D grid map canvas.
 *
 * Coordinate spaces:
 *   - **World**: integer grid cells. Cell (x,y) occupies pixel rect
 *     [x*cellPx, y*cellPx] → [(x+1)*cellPx, (y+1)*cellPx] in world space.
 *   - **Screen**: CSS pixels relative to the canvas element origin.
 *
 * Camera transform (world → screen):
 *   screenX = worldX * zoom + panX
 *   screenY = worldY * zoom + panY
 *
 * Inverse (screen → world):
 *   worldX = (screenX - panX) / zoom
 *   worldY = (screenY - panY) / zoom
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Camera {
  panX: number;
  panY: number;
  zoom: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface CellCoord {
  cx: number;
  cy: number;
}

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

export const DEFAULT_CAMERA: Camera = { panX: 40, panY: 40, zoom: 1 };
export const MIN_ZOOM = 0.15;
export const MAX_ZOOM = 5;

// ---------------------------------------------------------------------------
// Transforms
// ---------------------------------------------------------------------------

/**
 * Convert world-space pixel coordinate to screen-space pixel coordinate.
 */
export function worldToScreen(cam: Camera, wx: number, wy: number): Vec2 {
  return {
    x: wx * cam.zoom + cam.panX,
    y: wy * cam.zoom + cam.panY,
  };
}

/**
 * Convert screen-space pixel coordinate to world-space pixel coordinate.
 */
export function screenToWorld(cam: Camera, sx: number, sy: number): Vec2 {
  return {
    x: (sx - cam.panX) / cam.zoom,
    y: (sy - cam.panY) / cam.zoom,
  };
}

/**
 * Snap a world-space pixel coordinate to the integer grid cell it falls in.
 * Returns cell indices (cx, cy), not pixel positions.
 */
export function snapToCell(worldX: number, worldY: number, cellPx: number): CellCoord {
  return {
    cx: Math.floor(worldX / cellPx),
    cy: Math.floor(worldY / cellPx),
  };
}

/**
 * Get the top-left world-space pixel position of a grid cell.
 */
export function cellToWorld(cx: number, cy: number, cellPx: number): Vec2 {
  return {
    x: cx * cellPx,
    y: cy * cellPx,
  };
}

// ---------------------------------------------------------------------------
// Camera mutations (returns new camera, does not mutate)
// ---------------------------------------------------------------------------

/**
 * Pan the camera by (dx, dy) screen pixels.
 */
export function panCamera(cam: Camera, dx: number, dy: number): Camera {
  return { ...cam, panX: cam.panX + dx, panY: cam.panY + dy };
}

/**
 * Zoom the camera by a factor, keeping the screen point (cx, cy) fixed.
 */
export function zoomCamera(cam: Camera, factor: number, cx: number, cy: number): Camera {
  const newZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.zoom * factor));
  const ratio = newZoom / cam.zoom;
  return {
    panX: cx - (cx - cam.panX) * ratio,
    panY: cy - (cy - cam.panY) * ratio,
    zoom: newZoom,
  };
}

// ---------------------------------------------------------------------------
// Viewport culling
// ---------------------------------------------------------------------------

/**
 * Returns the range of visible grid cells given canvas dimensions and camera.
 * Used to cull drawing to only visible cells.
 */
export function visibleCellRange(
  cam: Camera,
  canvasW: number,
  canvasH: number,
  cellPx: number,
  gridW: number,
  gridH: number
): { x0: number; y0: number; x1: number; y1: number } {
  const topLeft = screenToWorld(cam, 0, 0);
  const botRight = screenToWorld(cam, canvasW, canvasH);

  return {
    x0: Math.max(0, Math.floor(topLeft.x / cellPx)),
    y0: Math.max(0, Math.floor(topLeft.y / cellPx)),
    x1: Math.min(gridW - 1, Math.floor(botRight.x / cellPx)),
    y1: Math.min(gridH - 1, Math.floor(botRight.y / cellPx)),
  };
}
