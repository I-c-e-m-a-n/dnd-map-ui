/**
 * Procgen primitives — stamping, scatter, cellular automata, flood-fill validation.
 *
 * These are low-level building blocks used by biome recipes.
 */

import { SeededRNG } from "./rng.js";
import { SparseChunkMap, type ChunkDims } from "@dnd-map/shared";

// ---------------------------------------------------------------------------
// TerrainWriter — abstraction over the terrain Uint8Array
// ---------------------------------------------------------------------------

export interface TerrainWriter {
  readonly w: number;
  readonly h: number;
  readonly d: number;
  /** Set terrain at (x, y, z). Out-of-bounds writes are silently ignored. */
  set(x: number, y: number, z: number, terrainType: number): void;
  /** Get terrain at (x, y, z). Out-of-bounds returns 0. */
  get(x: number, y: number, z: number): number;
}

export function createTerrainWriter(terrain: Uint8Array, w: number, h: number, d: number): TerrainWriter {
  return {
    w, h, d,
    set(x: number, y: number, z: number, t: number) {
      if (x < 0 || x >= w || y < 0 || y >= h || z < 0 || z >= d) return;
      terrain[x + y * w + z * w * h] = t;
    },
    get(x: number, y: number, z: number): number {
      if (x < 0 || x >= w || y < 0 || y >= h || z < 0 || z >= d) return 0;
      return terrain[x + y * w + z * w * h];
    },
  };
}

/** SparseChunkMap-backed TerrainWriter for large maps (no monolithic allocation). */
export function createSparseTerrainWriter(map: SparseChunkMap, w: number, h: number, d: number): TerrainWriter {
  return {
    w, h, d,
    set(x: number, y: number, z: number, t: number) {
      if (x < 0 || x >= w || y < 0 || y >= h || z < 0 || z >= d) return;
      map.set(x, y, z, t);
    },
    get(x: number, y: number, z: number): number {
      if (x < 0 || x >= w || y < 0 || y >= h || z < 0 || z >= d) return 0;
      return map.get(x, y, z);
    },
  };
}

// ---------------------------------------------------------------------------
// Stamp primitives
// ---------------------------------------------------------------------------

/** Fill a rectangle on a z-slice. */
export function stampRect(
  tw: TerrainWriter,
  x0: number, y0: number, x1: number, y1: number, z: number,
  terrainType: number,
): void {
  const minX = Math.max(0, Math.min(x0, x1));
  const maxX = Math.min(tw.w - 1, Math.max(x0, x1));
  const minY = Math.max(0, Math.min(y0, y1));
  const maxY = Math.min(tw.h - 1, Math.max(y0, y1));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      tw.set(x, y, z, terrainType);
    }
  }
}

/** Fill a circle on a z-slice. */
export function stampCircle(
  tw: TerrainWriter,
  cx: number, cy: number, radius: number, z: number,
  terrainType: number,
): void {
  const r2 = radius * radius;
  const minX = Math.max(0, Math.floor(cx - radius));
  const maxX = Math.min(tw.w - 1, Math.ceil(cx + radius));
  const minY = Math.max(0, Math.floor(cy - radius));
  const maxY = Math.min(tw.h - 1, Math.ceil(cy + radius));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r2) {
        tw.set(x, y, z, terrainType);
      }
    }
  }
}

/** Draw a line on a z-slice (Bresenham). */
export function stampLine(
  tw: TerrainWriter,
  x0: number, y0: number, x1: number, y1: number, z: number,
  terrainType: number,
  width: number = 1,
): void {
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let cx = x0, cy = y0;

  while (true) {
    if (width <= 1) {
      tw.set(cx, cy, z, terrainType);
    } else {
      stampCircle(tw, cx, cy, width / 2, z, terrainType);
    }
    if (cx === x1 && cy === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; cx += sx; }
    if (e2 < dx) { err += dx; cy += sy; }
  }
}

// ---------------------------------------------------------------------------
// Scatter with Poisson-ish spacing
// ---------------------------------------------------------------------------

/**
 * Scatter N points on a z-slice with minimum distance constraint.
 * Returns array of [x, y] positions.
 */
export function scatterPoints(
  rng: SeededRNG,
  w: number, h: number,
  count: number,
  minDist: number,
  maxAttempts: number = 30,
): [number, number][] {
  const points: [number, number][] = [];
  const minDist2 = minDist * minDist;

  for (let i = 0; i < count; i++) {
    let placed = false;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const px = rng.int(0, w - 1);
      const py = rng.int(0, h - 1);
      let tooClose = false;
      for (const [ox, oy] of points) {
        const dx = px - ox, dy = py - oy;
        if (dx * dx + dy * dy < minDist2) { tooClose = true; break; }
      }
      if (!tooClose) {
        points.push([px, py]);
        placed = true;
        break;
      }
    }
    if (!placed && points.length === 0) {
      // Force at least one point
      points.push([rng.int(0, w - 1), rng.int(0, h - 1)]);
    }
  }
  return points;
}

// ---------------------------------------------------------------------------
// Cellular automata for caves
// ---------------------------------------------------------------------------

/**
 * Run cellular automata on a 2D grid (z-slice).
 * @param grid - 2D boolean grid (true = wall, false = open)
 * @param w - width
 * @param h - height
 * @param iterations - number of smoothing passes
 * @param birthThreshold - neighbors needed to become wall
 * @param deathThreshold - neighbors needed to stay wall
 */
export function cellularAutomata(
  grid: boolean[],
  w: number,
  h: number,
  iterations: number,
  birthThreshold: number = 5,
  deathThreshold: number = 4,
): boolean[] {
  let current = [...grid];
  let next = new Array(w * h);

  for (let iter = 0; iter < iterations; iter++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let neighbors = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) {
              neighbors++; // edges count as walls
            } else if (current[nx + ny * w]) {
              neighbors++;
            }
          }
        }

        const idx = x + y * w;
        if (current[idx]) {
          next[idx] = neighbors >= deathThreshold;
        } else {
          next[idx] = neighbors >= birthThreshold;
        }
      }
    }
    current = [...next];
  }

  return current;
}

/**
 * Initialize a random boolean grid for cellular automata.
 * @param rng - seeded RNG
 * @param w - width
 * @param h - height
 * @param fillChance - probability of wall (typically 0.45-0.55)
 */
export function initCaveGrid(rng: SeededRNG, w: number, h: number, fillChance: number = 0.48): boolean[] {
  const grid = new Array(w * h);
  for (let i = 0; i < w * h; i++) {
    grid[i] = rng.chance(fillChance);
  }
  // Ensure borders are walls
  for (let x = 0; x < w; x++) {
    grid[x] = true;
    grid[x + (h - 1) * w] = true;
  }
  for (let y = 0; y < h; y++) {
    grid[y * w] = true;
    grid[w - 1 + y * w] = true;
  }
  return grid;
}

// ---------------------------------------------------------------------------
// BSP for rooms (village/dungeon generation)
// ---------------------------------------------------------------------------

export interface BSPRoom {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Binary Space Partitioning to generate non-overlapping rooms.
 */
export function bspRooms(
  rng: SeededRNG,
  areaW: number,
  areaH: number,
  minRoomSize: number = 6,
  maxRoomSize: number = 20,
  maxDepth: number = 5,
): BSPRoom[] {
  interface BSPNode {
    x: number; y: number; w: number; h: number;
    left?: BSPNode; right?: BSPNode;
    room?: BSPRoom;
  }

  function split(node: BSPNode, depth: number): void {
    if (depth >= maxDepth) return;
    if (node.w < minRoomSize * 2 + 2 && node.h < minRoomSize * 2 + 2) return;

    const splitH = node.w > node.h
      ? rng.chance(0.7)
      : node.h > node.w
        ? !rng.chance(0.7)
        : rng.chance(0.5);

    if (splitH) {
      if (node.w < minRoomSize * 2 + 2) return;
      const splitAt = rng.int(minRoomSize + 1, node.w - minRoomSize - 1);
      node.left = { x: node.x, y: node.y, w: splitAt, h: node.h };
      node.right = { x: node.x + splitAt, y: node.y, w: node.w - splitAt, h: node.h };
    } else {
      if (node.h < minRoomSize * 2 + 2) return;
      const splitAt = rng.int(minRoomSize + 1, node.h - minRoomSize - 1);
      node.left = { x: node.x, y: node.y, w: node.w, h: splitAt };
      node.right = { x: node.x, y: node.y + splitAt, w: node.w, h: node.h - splitAt };
    }

    split(node.left, depth + 1);
    split(node.right, depth + 1);
  }

  function placeRooms(node: BSPNode): void {
    if (node.left && node.right) {
      placeRooms(node.left);
      placeRooms(node.right);
      return;
    }
    // Leaf — place a room
    const rw = rng.int(minRoomSize, Math.min(maxRoomSize, node.w - 2));
    const rh = rng.int(minRoomSize, Math.min(maxRoomSize, node.h - 2));
    const rx = node.x + rng.int(1, node.w - rw - 1);
    const ry = node.y + rng.int(1, node.h - rh - 1);
    node.room = { x: rx, y: ry, w: rw, h: rh };
  }

  function collectRooms(node: BSPNode): BSPRoom[] {
    if (node.room) return [node.room];
    const rooms: BSPRoom[] = [];
    if (node.left) rooms.push(...collectRooms(node.left));
    if (node.right) rooms.push(...collectRooms(node.right));
    return rooms;
  }

  const root: BSPNode = { x: 0, y: 0, w: areaW, h: areaH };
  split(root, 0);
  placeRooms(root);
  return collectRooms(root);
}

// ---------------------------------------------------------------------------
// Heightmap extrusion — convert 2D heightmap to stacked voxels
// ---------------------------------------------------------------------------

/**
 * Extrude a 2D heightmap into 3D terrain by stacking the given terrainType.
 * Heights are clamped to [0, maxD).
 */
export function extrudeHeightmap(
  tw: TerrainWriter,
  heightmap: number[][],
  terrainType: number,
  baseZ: number = 0,
): void {
  for (let y = 0; y < tw.h && y < heightmap.length; y++) {
    for (let x = 0; x < tw.w && x < heightmap[y].length; x++) {
      const h = Math.min(heightmap[y][x], tw.d - baseZ);
      for (let z = baseZ; z < baseZ + h; z++) {
        tw.set(x, y, z, terrainType);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Validation — flood-fill reachability
// ---------------------------------------------------------------------------

/**
 * Count reachable open cells from a start point on a z-slice.
 * Open = terrain > 0 (or terrain === 0 if countVoid is true).
 * Returns number of reachable cells.
 */
export function floodFillCount(
  tw: TerrainWriter,
  startX: number, startY: number, z: number,
  isOpen: (terrainType: number) => boolean,
  budget: number = 100_000,
): number {
  if (!isOpen(tw.get(startX, startY, z))) return 0;

  const visited = new Set<number>();
  const queue: [number, number][] = [[startX, startY]];
  const key = (x: number, y: number) => x + y * tw.w;
  visited.add(key(startX, startY));
  let count = 0;

  while (queue.length > 0 && count < budget) {
    const [cx, cy] = queue.shift()!;
    count++;

    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || nx >= tw.w || ny < 0 || ny >= tw.h) continue;
      const k = key(nx, ny);
      if (visited.has(k)) continue;
      if (!isOpen(tw.get(nx, ny, z))) continue;
      visited.add(k);
      queue.push([nx, ny]);
    }
  }

  return count;
}

/**
 * Find the first open cell on a z-slice (scanning left-to-right, top-to-bottom).
 * Returns [x, y] or null if none found.
 */
export function findOpenCell(
  tw: TerrainWriter,
  z: number,
  isOpen: (terrainType: number) => boolean,
): [number, number] | null {
  for (let y = 0; y < tw.h; y++) {
    for (let x = 0; x < tw.w; x++) {
      if (isOpen(tw.get(x, y, z))) return [x, y];
    }
  }
  return null;
}

/**
 * Find spawn candidates — open cells on a z-slice that are not at map edges.
 */
export function findSpawnCandidates(
  tw: TerrainWriter,
  z: number,
  isOpen: (terrainType: number) => boolean,
  margin: number = 2,
  maxCandidates: number = 100,
): [number, number][] {
  const candidates: [number, number][] = [];
  for (let y = margin; y < tw.h - margin && candidates.length < maxCandidates; y++) {
    for (let x = margin; x < tw.w - margin && candidates.length < maxCandidates; x++) {
      if (isOpen(tw.get(x, y, z))) {
        candidates.push([x, y]);
      }
    }
  }
  return candidates;
}
