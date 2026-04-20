/**
 * Biome recipes — deterministic terrain generation for each biome type.
 *
 * Each recipe takes a MapSpec + SeededRNG and writes terrain into a TerrainWriter.
 *
 * Terrain indices (matching TERRAIN_COLORS in MapCanvas3D):
 *   0  = void        1 = grass      2 = dirt       3 = water
 *   4  = stone       5 = sand       6 = forest     7 = lava
 *   8  = ice         9 = wood      10 = arcane    11 = dark
 *  12  = gold       13 = marble    14 = swamp     15 = fire
 */

import type { MapSpec } from "@dnd-map/shared";
import { SeededRNG } from "./rng.js";
import { Noise2D } from "./noise.js";
import {
  type TerrainWriter,
  stampRect,
  stampCircle,
  stampLine,
  scatterPoints,
  cellularAutomata,
  initCaveGrid,
  bspRooms,
  extrudeHeightmap,
  floodFillCount,
  findOpenCell,
} from "./primitives.js";

const T = {
  VOID: 0, GRASS: 1, DIRT: 2, WATER: 3, STONE: 4, SAND: 5,
  FOREST: 6, LAVA: 7, ICE: 8, WOOD: 9, ARCANE: 10, DARK: 11,
  GOLD: 12, MARBLE: 13, SWAMP: 14, FIRE: 15,
} as const;

export type BiomeRecipe = (spec: MapSpec, rng: SeededRNG, tw: TerrainWriter) => void;

// =====================================================================
// Shared helpers
// =====================================================================

function generateHeightmap(
  noise: Noise2D, w: number, h: number,
  scale: number, octaves: number, minH: number, maxH: number,
): number[][] {
  const hmap: number[][] = [];
  for (let y = 0; y < h; y++) {
    hmap[y] = [];
    for (let x = 0; x < w; x++) {
      const n = noise.fbm(x / scale, y / scale, octaves);
      hmap[y][x] = Math.round(minH + ((n + 1) / 2) * (maxH - minH));
    }
  }
  return hmap;
}

/** Ensure the largest connected open region is truly connected by
 *  flood-filling from the biggest pocket and walling off orphans. */
function ensureConnected(tw: TerrainWriter, z: number, floorType: number, wallType: number): void {
  const isOpen = (t: number) => t !== wallType && t !== T.VOID;
  // Find the cell with largest flood-fill
  let bestStart: [number, number] | null = null;
  let bestCount = 0;
  const visited = new Uint8Array(tw.w * tw.h);

  for (let y = 1; y < tw.h - 1; y++) {
    for (let x = 1; x < tw.w - 1; x++) {
      const idx = x + y * tw.w;
      if (visited[idx] || !isOpen(tw.get(x, y, z))) continue;

      // BFS
      const queue: [number, number][] = [[x, y]];
      const region: [number, number][] = [];
      visited[idx] = 1;
      while (queue.length > 0) {
        const [cx, cy] = queue.shift()!;
        region.push([cx, cy]);
        for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || nx >= tw.w || ny < 0 || ny >= tw.h) continue;
          const ni = nx + ny * tw.w;
          if (visited[ni] || !isOpen(tw.get(nx, ny, z))) continue;
          visited[ni] = 1;
          queue.push([nx, ny]);
        }
      }
      if (region.length > bestCount) {
        bestCount = region.length;
        bestStart = [x, y];
      }
    }
  }
  if (!bestStart) return;

  // Mark the best region, wall off everything else
  const inMain = new Uint8Array(tw.w * tw.h);
  const q2: [number, number][] = [[bestStart[0], bestStart[1]]];
  inMain[bestStart[0] + bestStart[1] * tw.w] = 1;
  while (q2.length > 0) {
    const [cx, cy] = q2.shift()!;
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || nx >= tw.w || ny < 0 || ny >= tw.h) continue;
      const ni = nx + ny * tw.w;
      if (inMain[ni] || !isOpen(tw.get(nx, ny, z))) continue;
      inMain[ni] = 1;
      q2.push([nx, ny]);
    }
  }

  for (let y = 0; y < tw.h; y++) {
    for (let x = 0; x < tw.w; x++) {
      if (isOpen(tw.get(x, y, z)) && !inMain[x + y * tw.w]) {
        tw.set(x, y, z, wallType);
      }
    }
  }
}

function addClutter(tw: TerrainWriter, level: string, clutterType: number, rng: SeededRNG, z = 0): void {
  const density = level === "low" ? 0.015 : level === "high" ? 0.08 : 0.04;
  const count = Math.round(tw.w * tw.h * density);
  const minDist = level === "high" ? 2 : level === "low" ? 6 : 3;
  const pts = scatterPoints(rng, tw.w, tw.h, count, minDist);
  for (const [px, py] of pts) {
    const cur = tw.get(px, py, z);
    if (cur === T.WATER || cur === T.LAVA || cur === T.VOID) continue;
    if (rng.chance(0.5)) {
      tw.set(px, py, z, clutterType);
    } else {
      stampCircle(tw, px, py, rng.float(0.6, 1.4), z, clutterType);
    }
  }
}

function addEncounterStyle(tw: TerrainWriter, style: string, wallType: number, rng: SeededRNG, z = 0): void {
  if (style === "open") return;
  const n = style === "chokepoints" ? rng.int(4, 7) : rng.int(1, 3);
  for (let i = 0; i < n; i++) {
    const cx = rng.int(Math.floor(tw.w * 0.2), Math.floor(tw.w * 0.8));
    const cy = rng.int(Math.floor(tw.h * 0.2), Math.floor(tw.h * 0.8));
    if (rng.chance(0.5)) {
      const len = rng.int(5, 15);
      const horiz = rng.chance(0.5);
      const gap = rng.int(1, 3);
      const gapStart = rng.int(1, Math.max(1, len - gap - 1));
      for (let j = 0; j < len; j++) {
        if (j >= gapStart && j < gapStart + gap) continue;
        if (horiz) tw.set(cx + j - Math.floor(len / 2), cy, z, wallType);
        else tw.set(cx, cy + j - Math.floor(len / 2), z, wallType);
      }
    } else {
      for (let j = 0; j < rng.int(2, 5); j++) {
        tw.set(cx + rng.int(-3, 3), cy + rng.int(-3, 3), z, wallType);
      }
    }
  }
}

function processNotes(tw: TerrainWriter, rng: SeededRNG, notes: string): void {
  if (!notes) return;
  const lo = notes.toLowerCase();
  if (lo.includes("bridge")) {
    const cx = Math.floor(tw.w / 2), cy = Math.floor(tw.h / 2);
    stampLine(tw, cx - 10, cy, cx + 10, cy, 0, T.WOOD, 2);
  }
  if (lo.includes("plaza")) {
    const cx = Math.floor(tw.w / 2), cy = Math.floor(tw.h / 2);
    stampCircle(tw, cx, cy, rng.int(6, 12), 0, T.MARBLE);
  }
  if (lo.includes("altar")) {
    const cx = rng.int(Math.floor(tw.w * 0.3), Math.floor(tw.w * 0.7));
    const cy = rng.int(Math.floor(tw.h * 0.3), Math.floor(tw.h * 0.7));
    stampCircle(tw, cx, cy, 3, 0, T.ARCANE);
    tw.set(cx, cy, 0, T.GOLD);
  }
  if (lo.includes("cave_entrance")) {
    const cx = rng.int(Math.floor(tw.w * 0.6), Math.floor(tw.w * 0.85));
    const cy = rng.int(Math.floor(tw.h * 0.3), Math.floor(tw.h * 0.7));
    stampCircle(tw, cx, cy, rng.int(3, 5), 0, T.DARK);
  }
}

// =====================================================================
// 1) BEACH — shoreline curve, water mass, sand band, dunes, scatter
// =====================================================================

const recipeBeach: BiomeRecipe = (spec, rng, tw) => {
  const noise = new Noise2D(rng.fork());
  const noiseDetail = new Noise2D(rng.fork());

  // Start with grass/stone inland
  for (let y = 0; y < tw.h; y++) {
    for (let x = 0; x < tw.w; x++) {
      tw.set(x, y, 0, noise.sample(x / 20, y / 20) > 0.1 ? T.GRASS : T.STONE);
    }
  }

  // Shoreline curve: water on the left, sand band, then inland
  const shoreCenter = Math.floor(tw.w * 0.35);
  const phaseOffset = rng.float(0, Math.PI * 2);
  for (let y = 0; y < tw.h; y++) {
    const curveOffset = Math.round(
      noise.fbm(y / 30, 0.5, 3) * tw.w * 0.12 +
      Math.sin(y * 0.04 + phaseOffset) * tw.w * 0.06
    );
    const shoreLine = shoreCenter + curveOffset;
    const sandWidth = rng.int(4, 8) + Math.round(noiseDetail.sample(y / 10, 0) * 2);

    for (let x = 0; x < tw.w; x++) {
      if (x < shoreLine - sandWidth) {
        tw.set(x, y, 0, T.WATER);
      } else if (x < shoreLine) {
        tw.set(x, y, 0, T.SAND);
      }
      // else keep inland terrain
    }
  }

  // Dunes — small stacked sand humps in the sand band
  const duneRng = rng.fork();
  for (let y = 0; y < tw.h; y += rng.int(6, 12)) {
    for (let x = 0; x < tw.w; x++) {
      if (tw.get(x, y, 0) !== T.SAND) continue;
      if (duneRng.chance(0.3) && tw.d > 1) {
        const duneW = duneRng.int(2, 5);
        for (let dx = 0; dx < duneW; dx++) {
          tw.set(x + dx, y, 1, T.SAND);
        }
        x += duneW + 2;
      }
    }
  }

  // Scatter rocks and seaweed on sand
  const scatterRng = rng.fork();
  const rockPts = scatterPoints(scatterRng, tw.w, tw.h, Math.floor(tw.w * tw.h * 0.01), 4);
  for (const [px, py] of rockPts) {
    if (tw.get(px, py, 0) === T.SAND) {
      tw.set(px, py, 0, scatterRng.chance(0.6) ? T.STONE : T.FOREST);
    }
  }

  addClutter(tw, spec.clutter, T.GRASS, rng.fork());
  addEncounterStyle(tw, spec.encounterStyle, T.STONE, rng.fork());
  processNotes(tw, rng.fork(), spec.notes);
};

// =====================================================================
// 2) CAVE — cellular automata, guaranteed connected cavern, pillars,
//    mushroom pockets, optional underground lake
// =====================================================================

const recipeCave: BiomeRecipe = (spec, rng, tw) => {
  const noise = new Noise2D(rng.fork());

  // Cellular automata: carve from solid rock
  const grid = initCaveGrid(rng, tw.w, tw.h, 0.46);
  const smoothed = cellularAutomata(grid, tw.w, tw.h, 6, 5, 4);

  for (let y = 0; y < tw.h; y++) {
    for (let x = 0; x < tw.w; x++) {
      const isWall = smoothed[x + y * tw.w];
      tw.set(x, y, 0, isWall ? T.STONE : T.DIRT);
      // Stack stone walls to z=1..2 for visual depth
      if (isWall && tw.d > 1) {
        tw.set(x, y, 1, T.STONE);
        if (tw.d > 2) tw.set(x, y, 2, T.STONE);
      }
    }
  }

  // Guarantee one main connected cavern network
  ensureConnected(tw, 0, T.DIRT, T.STONE);

  // Pillars — scattered stacked stone columns inside open floor
  const pillarRng = rng.fork();
  const pillarPts = scatterPoints(pillarRng, tw.w, tw.h, Math.floor(tw.w * tw.h * 0.005), 6);
  for (const [px, py] of pillarPts) {
    if (tw.get(px, py, 0) !== T.DIRT) continue;
    for (let z = 0; z < Math.min(tw.d, 3); z++) {
      tw.set(px, py, z, T.STONE);
    }
  }

  // Mushroom pockets — clusters of dark/arcane on floor
  const mushRng = rng.fork();
  const mushCount = mushRng.int(3, 8);
  for (let i = 0; i < mushCount; i++) {
    const mx = mushRng.int(5, tw.w - 5);
    const my = mushRng.int(5, tw.h - 5);
    if (tw.get(mx, my, 0) !== T.DIRT) continue;
    const r = mushRng.int(2, 4);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const nx = mx + dx, ny = my + dy;
        if (tw.get(nx, ny, 0) === T.DIRT) {
          tw.set(nx, ny, 0, mushRng.chance(0.6) ? T.DARK : T.ARCANE);
        }
      }
    }
  }

  // Optional underground lake
  if (spec.water !== "none") {
    const lakeRng = rng.fork();
    const lcx = lakeRng.int(Math.floor(tw.w * 0.25), Math.floor(tw.w * 0.75));
    const lcy = lakeRng.int(Math.floor(tw.h * 0.25), Math.floor(tw.h * 0.75));
    const lr = lakeRng.int(6, Math.min(15, Math.floor(tw.w / 6)));
    for (let dy = -lr; dy <= lr; dy++) {
      for (let dx = -lr; dx <= lr; dx++) {
        const dist = Math.sqrt(dx * dx + dy * dy);
        const jitter = noise.sample((lcx + dx) / 5, (lcy + dy) / 5) * lr * 0.25;
        if (dist < lr + jitter) {
          const nx = lcx + dx, ny = lcy + dy;
          if (nx >= 0 && nx < tw.w && ny >= 0 && ny < tw.h) {
            tw.set(nx, ny, 0, T.WATER);
            // Clear walls above water
            for (let z = 1; z < tw.d; z++) tw.set(nx, ny, z, T.VOID);
          }
        }
      }
    }
  }

  addEncounterStyle(tw, spec.encounterStyle, T.STONE, rng.fork());
  processNotes(tw, rng.fork(), spec.notes);
};

// =====================================================================
// 3) VILLAGE — road graph, plaza, building stamps, fences/trees
// =====================================================================

const recipeVillage: BiomeRecipe = (spec, rng, tw) => {
  const noise = new Noise2D(rng.fork());

  // Base: grass
  stampRect(tw, 0, 0, tw.w - 1, tw.h - 1, 0, T.GRASS);

  const cx = Math.floor(tw.w / 2), cy = Math.floor(tw.h / 2);

  // Road graph — cross/plus through center
  const roadW = rng.int(2, 4);
  // Horizontal road
  for (let x = 0; x < tw.w; x++) {
    for (let dy = -roadW; dy <= roadW; dy++) {
      const jitter = Math.round(noise.sample(x / 15, 0) * 1);
      tw.set(x, cy + dy + jitter, 0, T.DIRT);
    }
  }
  // Vertical road
  for (let y = 0; y < tw.h; y++) {
    for (let dx = -roadW; dx <= roadW; dx++) {
      const jitter = Math.round(noise.sample(0, y / 15) * 1);
      tw.set(cx + dx + jitter, y, 0, T.DIRT);
    }
  }

  // Plaza stamp in center
  const plazaR = rng.int(6, 10);
  stampCircle(tw, cx, cy, plazaR, 0, T.MARBLE);

  // Buildings aligned to roads via BSP in each quadrant
  const buildRng = rng.fork();
  const quadrants = [
    { x: 2, y: 2, w: cx - roadW - 4, h: cy - roadW - 4 },
    { x: cx + roadW + 2, y: 2, w: tw.w - cx - roadW - 4, h: cy - roadW - 4 },
    { x: 2, y: cy + roadW + 2, w: cx - roadW - 4, h: tw.h - cy - roadW - 4 },
    { x: cx + roadW + 2, y: cy + roadW + 2, w: tw.w - cx - roadW - 4, h: tw.h - cy - roadW - 4 },
  ];

  for (const q of quadrants) {
    if (q.w < 12 || q.h < 12) continue;
    const rooms = bspRooms(buildRng, q.w, q.h, 5, 12, 3);
    for (const room of rooms) {
      const rx = q.x + room.x, ry = q.y + room.y;
      // Floor
      stampRect(tw, rx, ry, rx + room.w - 1, ry + room.h - 1, 0, T.WOOD);
      // Walls
      for (let x = rx; x < rx + room.w; x++) {
        tw.set(x, ry, 0, T.STONE);
        tw.set(x, ry + room.h - 1, 0, T.STONE);
      }
      for (let y = ry; y < ry + room.h; y++) {
        tw.set(rx, y, 0, T.STONE);
        tw.set(rx + room.w - 1, y, 0, T.STONE);
      }
      // Door facing road
      const doorSide = buildRng.int(0, 3);
      const dp = buildRng.int(2, Math.max(2, (doorSide <= 1 ? room.h : room.w) - 3));
      switch (doorSide) {
        case 0: tw.set(rx, ry + dp, 0, T.DIRT); break;
        case 1: tw.set(rx + room.w - 1, ry + dp, 0, T.DIRT); break;
        case 2: tw.set(rx + dp, ry, 0, T.DIRT); break;
        case 3: tw.set(rx + dp, ry + room.h - 1, 0, T.DIRT); break;
      }
    }
  }

  // Fences/trees scatter — keep traversal lanes open (only on grass)
  const treeRng = rng.fork();
  const treePts = scatterPoints(treeRng, tw.w, tw.h, Math.floor(tw.w * tw.h * 0.02), 4);
  for (const [px, py] of treePts) {
    if (tw.get(px, py, 0) === T.GRASS) {
      tw.set(px, py, 0, treeRng.chance(0.7) ? T.FOREST : T.WOOD);
    }
  }

  if (spec.water !== "none") {
    // River through village
    const riverRng = rng.fork();
    const riverOff = rng.int(-10, 10);
    const riverW = rng.int(2, 4);
    for (let y = 0; y < tw.h; y++) {
      const rx = Math.floor(tw.w * 0.75) + riverOff + Math.round(noise.sample(y / 20, 5) * 5);
      for (let dx = -riverW; dx <= riverW; dx++) {
        if (rx + dx >= 0 && rx + dx < tw.w) {
          tw.set(rx + dx, y, 0, T.WATER);
        }
      }
    }
  }

  processNotes(tw, rng.fork(), spec.notes);
};

// =====================================================================
// 4) MOUNTAIN PASS — fBm heightmap, stacked stone cliffs,
//    guaranteed pass corridor, snow caps, optional bridge
// =====================================================================

const recipeMountainPass: BiomeRecipe = (spec, rng, tw) => {
  const noise = new Noise2D(rng.fork());
  const noiseSnow = new Noise2D(rng.fork());

  // Heightmap
  const maxElev = Math.min(tw.d - 1, 10);
  const hmap = generateHeightmap(noise, tw.w, tw.h, 35, 5, 0, maxElev);

  // Cliffy quantization
  if (spec.topology === "cliffy") {
    const step = 3;
    for (let y = 0; y < tw.h; y++)
      for (let x = 0; x < tw.w; x++)
        hmap[y][x] = Math.round(hmap[y][x] / step) * step;
  }

  // Extrude stone cliffs
  extrudeHeightmap(tw, hmap, T.STONE);

  // Carve a guaranteed pass corridor left→right through the center
  const passY = Math.floor(tw.h / 2);
  const passHalfW = rng.int(4, 7);
  for (let x = 0; x < tw.w; x++) {
    const jitter = Math.round(noise.sample(x / 10, 100) * 3);
    for (let dy = -passHalfW; dy <= passHalfW; dy++) {
      const y = passY + dy + jitter;
      if (y < 0 || y >= tw.h) continue;
      for (let z = 0; z < tw.d; z++) {
        tw.set(x, y, z, z === 0 ? T.DIRT : T.VOID);
      }
    }
  }

  // Snow caps at higher elevations
  for (let y = 0; y < tw.h; y++) {
    for (let x = 0; x < tw.w; x++) {
      const h = hmap[y]?.[x] ?? 0;
      if (h >= maxElev - 2 && noiseSnow.sample(x / 8, y / 8) > -0.2) {
        tw.set(x, y, h, T.ICE);
      }
    }
  }

  // Optional bridge stamp over the pass
  if (spec.notes.toLowerCase().includes("bridge") || rng.chance(0.3)) {
    const bx = Math.floor(tw.w / 2);
    const bridgeZ = 2;
    if (bridgeZ < tw.d) {
      for (let dy = -passHalfW - 1; dy <= passHalfW + 1; dy++) {
        tw.set(bx, passY + dy, bridgeZ, T.WOOD);
        tw.set(bx - 1, passY + dy, bridgeZ, T.WOOD);
      }
    }
  }

  addClutter(tw, spec.clutter, T.STONE, rng.fork());
  processNotes(tw, rng.fork(), spec.notes);
};

// =====================================================================
// 5) RUINS — broken walls, pillars, collapsed rubble, altar option
// =====================================================================

const recipeRuins: BiomeRecipe = (spec, rng, tw) => {
  const noise = new Noise2D(rng.fork());

  // Base: dirt/stone mosaic
  for (let y = 0; y < tw.h; y++) {
    for (let x = 0; x < tw.w; x++) {
      tw.set(x, y, 0, noise.sample(x / 8, y / 8) > 0 ? T.STONE : T.DIRT);
    }
  }

  // Ruined structures via BSP
  const rooms = bspRooms(rng.fork(), tw.w, tw.h, 6, 16, 4);
  for (const room of rooms) {
    // Floor
    stampRect(tw, room.x + 1, room.y + 1, room.x + room.w - 2, room.y + room.h - 2, 0, T.MARBLE);

    // Broken walls — only draw segments with random gaps
    for (let x = room.x; x < room.x + room.w; x++) {
      if (rng.chance(0.65)) { tw.set(x, room.y, 0, T.STONE); if (tw.d > 1 && rng.chance(0.4)) tw.set(x, room.y, 1, T.STONE); }
      if (rng.chance(0.55)) { tw.set(x, room.y + room.h - 1, 0, T.STONE); }
    }
    for (let y = room.y; y < room.y + room.h; y++) {
      if (rng.chance(0.65)) { tw.set(room.x, y, 0, T.STONE); if (tw.d > 1 && rng.chance(0.4)) tw.set(room.x, y, 1, T.STONE); }
      if (rng.chance(0.55)) { tw.set(room.x + room.w - 1, y, 0, T.STONE); }
    }

    // Collapsed rubble scatter inside rooms
    const rubbleRng = rng.fork();
    const rubbleCount = rubbleRng.int(2, 6);
    for (let i = 0; i < rubbleCount; i++) {
      const rx = room.x + rubbleRng.int(2, room.w - 3);
      const ry = room.y + rubbleRng.int(2, room.h - 3);
      tw.set(rx, ry, 0, T.STONE);
    }
  }

  // Pillar clusters
  const pillarRng = rng.fork();
  const pillarPts = scatterPoints(pillarRng, tw.w, tw.h, rng.int(8, 20), 6);
  for (const [px, py] of pillarPts) {
    if (tw.get(px, py, 0) === T.MARBLE || tw.get(px, py, 0) === T.DIRT) {
      for (let z = 0; z < Math.min(tw.d, rng.int(2, 4)); z++) {
        tw.set(px, py, z, T.STONE);
      }
    }
  }

  // Altar/ritual circle stamp option
  if (spec.notes.toLowerCase().includes("altar") || rng.chance(0.4)) {
    const acx = rng.int(Math.floor(tw.w * 0.3), Math.floor(tw.w * 0.7));
    const acy = rng.int(Math.floor(tw.h * 0.3), Math.floor(tw.h * 0.7));
    stampCircle(tw, acx, acy, 4, 0, T.ARCANE);
    tw.set(acx, acy, 0, T.GOLD);
    // Ring of stone pillars
    for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 4) {
      const px = acx + Math.round(Math.cos(angle) * 5);
      const py = acy + Math.round(Math.sin(angle) * 5);
      for (let z = 0; z < Math.min(tw.d, 3); z++) tw.set(px, py, z, T.STONE);
    }
  }

  addClutter(tw, spec.clutter, T.DARK, rng.fork());
  if (spec.water !== "none") {
    const lakeRng = rng.fork();
    const lcx = lakeRng.int(Math.floor(tw.w * 0.2), Math.floor(tw.w * 0.8));
    const lcy = lakeRng.int(Math.floor(tw.h * 0.2), Math.floor(tw.h * 0.8));
    stampCircle(tw, lcx, lcy, rng.int(4, 8), 0, T.WATER);
  }
  processNotes(tw, rng.fork(), spec.notes);
};

// =====================================================================
// 6) SHIP/BOAT — hull silhouette, deck, mast, railings, water surround
// =====================================================================

const recipeShip: BiomeRecipe = (spec, rng, tw) => {
  // Surround with water
  stampRect(tw, 0, 0, tw.w - 1, tw.h - 1, 0, T.WATER);

  const cx = Math.floor(tw.w / 2), cy = Math.floor(tw.h / 2);

  // Hull silhouette — pointed bow (bottom), wide stern (top)
  // Ship runs along Y axis: bow at low y, stern at high y
  const hullLen = Math.min(tw.h - 8, rng.int(Math.floor(tw.h * 0.5), Math.floor(tw.h * 0.75)));
  const hullMaxW = rng.int(Math.floor(tw.w * 0.12), Math.floor(tw.w * 0.2));
  const bowY = cy - Math.floor(hullLen / 2);
  const sternY = cy + Math.floor(hullLen / 2);

  for (let y = bowY; y <= sternY; y++) {
    const t = (y - bowY) / hullLen; // 0 at bow, 1 at stern
    // Tapered hull: narrow at bow, widest at 60%, slight taper at stern
    let halfW: number;
    if (t < 0.15) {
      halfW = Math.round(hullMaxW * (t / 0.15) * 0.5);
    } else if (t < 0.6) {
      halfW = Math.round(hullMaxW * (0.5 + 0.5 * ((t - 0.15) / 0.45)));
    } else {
      halfW = Math.round(hullMaxW * (1 - (t - 0.6) * 0.3));
    }

    for (let dx = -halfW; dx <= halfW; dx++) {
      const x = cx + dx;
      if (x < 0 || x >= tw.w) continue;
      // Deck = wood
      tw.set(x, y, 0, T.WOOD);

      // Railings — stacked wood at hull edges (z=1)
      if ((Math.abs(dx) >= halfW - 1) && tw.d > 1) {
        tw.set(x, y, 1, T.WOOD);
      }
    }
  }

  // Mast positions — 2 or 3 masts along the center
  const mastCount = hullLen > 40 ? 3 : 2;
  for (let m = 0; m < mastCount; m++) {
    const my = bowY + Math.floor(hullLen * (0.25 + m * 0.25));
    for (let z = 0; z < Math.min(tw.d, 4); z++) {
      tw.set(cx, my, z, T.DARK);
    }
    // Cross-beam
    if (tw.d > 2) {
      tw.set(cx - 1, my, 2, T.WOOD);
      tw.set(cx + 1, my, 2, T.WOOD);
    }
  }

  // Cabin at stern
  const cabinY0 = sternY - rng.int(4, 7);
  const cabinHW = Math.min(hullMaxW - 2, rng.int(3, 6));
  stampRect(tw, cx - cabinHW, cabinY0, cx + cabinHW, sternY - 1, 0, T.WOOD);
  // Cabin walls stacked
  if (tw.d > 1) {
    for (let x = cx - cabinHW; x <= cx + cabinHW; x++) {
      tw.set(x, cabinY0, 1, T.WOOD);
      tw.set(x, sternY - 1, 1, T.WOOD);
    }
    for (let y = cabinY0; y < sternY; y++) {
      tw.set(cx - cabinHW, y, 1, T.WOOD);
      tw.set(cx + cabinHW, y, 1, T.WOOD);
    }
  }

  processNotes(tw, rng.fork(), spec.notes);
};

// =====================================================================
// Remaining biomes (Forest, Swamp, Desert, Arctic, Volcano, City)
// kept with enhanced implementations
// =====================================================================

const recipeForest: BiomeRecipe = (spec, rng, tw) => {
  const noise = new Noise2D(rng.fork());
  stampRect(tw, 0, 0, tw.w - 1, tw.h - 1, 0, T.GRASS);
  for (let y = 0; y < tw.h; y++) {
    for (let x = 0; x < tw.w; x++) {
      if (noise.fbm(x / 15, y / 15, 3) > -0.1) tw.set(x, y, 0, T.FOREST);
    }
  }
  // Clearings
  for (let i = 0; i < rng.int(3, 7); i++) {
    stampCircle(tw, rng.int(10, tw.w - 10), rng.int(10, tw.h - 10), rng.int(5, 12), 0, T.GRASS);
  }
  // Paths
  for (let i = 0; i < rng.int(2, 4); i++) {
    stampLine(tw, rng.int(0, tw.w - 1), rng.int(0, tw.h - 1),
              rng.int(0, tw.w - 1), rng.int(0, tw.h - 1), 0, T.DIRT, 1);
  }
  if (spec.water !== "none") {
    const n2 = new Noise2D(rng.fork());
    const riverW = rng.int(2, 3);
    for (let y = 0; y < tw.h; y++) {
      const rx = Math.floor(tw.w * 0.5) + Math.round(n2.sample(y / 20, 0) * tw.w * 0.15);
      for (let dx = -riverW; dx <= riverW; dx++) {
        if (rx + dx >= 0 && rx + dx < tw.w) tw.set(rx + dx, y, 0, T.WATER);
      }
    }
  }
  addEncounterStyle(tw, spec.encounterStyle, T.FOREST, rng.fork());
  processNotes(tw, rng.fork(), spec.notes);
};

const recipeSwamp: BiomeRecipe = (spec, rng, tw) => {
  const noise = new Noise2D(rng.fork());
  stampRect(tw, 0, 0, tw.w - 1, tw.h - 1, 0, T.SWAMP);
  for (let y = 0; y < tw.h; y++) {
    for (let x = 0; x < tw.w; x++) {
      const n = noise.fbm(x / 12, y / 12, 3);
      if (n < -0.2) tw.set(x, y, 0, T.WATER);
      else if (n > 0.35) tw.set(x, y, 0, T.FOREST);
    }
  }
  addClutter(tw, spec.clutter, T.FOREST, rng.fork());
  addEncounterStyle(tw, spec.encounterStyle, T.SWAMP, rng.fork());
  processNotes(tw, rng.fork(), spec.notes);
};

const recipeDesert: BiomeRecipe = (spec, rng, tw) => {
  const noise = new Noise2D(rng.fork());
  for (let y = 0; y < tw.h; y++) {
    for (let x = 0; x < tw.w; x++) {
      tw.set(x, y, 0, T.SAND);
      if (noise.fbm(x / 20, y / 20, 3) > 0.3 && tw.d > 1) tw.set(x, y, 1, T.SAND);
    }
  }
  if (spec.water !== "none") {
    const lcx = rng.int(Math.floor(tw.w * 0.3), Math.floor(tw.w * 0.7));
    const lcy = rng.int(Math.floor(tw.h * 0.3), Math.floor(tw.h * 0.7));
    stampCircle(tw, lcx, lcy, rng.int(5, 12), 0, T.WATER);
    // Oasis vegetation
    for (let a = 0; a < 8; a++) {
      const ox = lcx + Math.round(Math.cos(a * Math.PI / 4) * rng.int(8, 14));
      const oy = lcy + Math.round(Math.sin(a * Math.PI / 4) * rng.int(8, 14));
      tw.set(ox, oy, 0, T.FOREST);
    }
  }
  addClutter(tw, spec.clutter, T.STONE, rng.fork());
  addEncounterStyle(tw, spec.encounterStyle, T.STONE, rng.fork());
  processNotes(tw, rng.fork(), spec.notes);
};

const recipeArctic: BiomeRecipe = (spec, rng, tw) => {
  const noise = new Noise2D(rng.fork());
  stampRect(tw, 0, 0, tw.w - 1, tw.h - 1, 0, T.ICE);
  for (let y = 0; y < tw.h; y++) {
    for (let x = 0; x < tw.w; x++) {
      const n = noise.fbm(x / 25, y / 25, 3);
      if (n > 0.2) tw.set(x, y, 0, T.STONE);
      if (n > 0.5 && tw.d > 1) tw.set(x, y, 1, T.STONE);
    }
  }
  if (spec.water !== "none") {
    const lcx = rng.int(Math.floor(tw.w * 0.2), Math.floor(tw.w * 0.8));
    const lcy = rng.int(Math.floor(tw.h * 0.2), Math.floor(tw.h * 0.8));
    stampCircle(tw, lcx, lcy, rng.int(6, 14), 0, T.WATER);
  }
  addClutter(tw, spec.clutter, T.ICE, rng.fork());
  addEncounterStyle(tw, spec.encounterStyle, T.STONE, rng.fork());
  processNotes(tw, rng.fork(), spec.notes);
};

const recipeVolcano: BiomeRecipe = (spec, rng, tw) => {
  const noise = new Noise2D(rng.fork());
  stampRect(tw, 0, 0, tw.w - 1, tw.h - 1, 0, T.DARK);
  const cx = Math.floor(tw.w / 2), cy = Math.floor(tw.h / 2);
  const maxR = Math.min(tw.w, tw.h) * 0.4;
  for (let y = 0; y < tw.h; y++) {
    for (let x = 0; x < tw.w; x++) {
      const dx = x - cx, dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < maxR) {
        const h = Math.round((1 - dist / maxR) * Math.min(tw.d - 1, 8));
        for (let z = 0; z <= h; z++) tw.set(x, y, z, T.STONE);
        if (dist < maxR * 0.2) {
          for (let z = 0; z <= h; z++) tw.set(x, y, z, z < 2 ? T.LAVA : T.FIRE);
        }
      }
    }
  }
  for (let i = 0; i < rng.int(2, 5); i++) {
    const angle = rng.float(0, Math.PI * 2);
    const len = rng.int(Math.floor(maxR * 0.4), Math.floor(maxR));
    stampLine(tw, cx, cy, cx + Math.round(Math.cos(angle) * len),
      cy + Math.round(Math.sin(angle) * len), 0, T.LAVA, 2);
  }
  addEncounterStyle(tw, spec.encounterStyle, T.STONE, rng.fork());
  processNotes(tw, rng.fork(), spec.notes);
};

const recipeCityStreets: BiomeRecipe = (spec, rng, tw) => {
  const noise = new Noise2D(rng.fork());
  stampRect(tw, 0, 0, tw.w - 1, tw.h - 1, 0, T.STONE);
  const blockSize = rng.int(10, 16);
  const streetW = rng.int(3, 5);
  for (let by = 0; by < tw.h; by += blockSize + streetW) {
    for (let bx = 0; bx < tw.w; bx += blockSize + streetW) {
      const bw = blockSize - rng.int(0, 3);
      const bh = blockSize - rng.int(0, 3);
      if (bx + bw >= tw.w || by + bh >= tw.h) continue;
      stampRect(tw, bx, by, bx + bw - 1, by + bh - 1, 0, T.WOOD);
      for (let x = bx; x < bx + bw; x++) { tw.set(x, by, 0, T.MARBLE); tw.set(x, by + bh - 1, 0, T.MARBLE); }
      for (let y = by; y < by + bh; y++) { tw.set(bx, y, 0, T.MARBLE); tw.set(bx + bw - 1, y, 0, T.MARBLE); }
      tw.set(bx + rng.int(1, Math.max(1, bw - 2)), by + bh - 1, 0, T.STONE);
    }
  }
  if (spec.water !== "none") {
    const n2 = new Noise2D(rng.fork());
    const canalX = Math.floor(tw.w * 0.5);
    for (let y = 0; y < tw.h; y++) {
      const rx = canalX + Math.round(n2.sample(y / 15, 0) * 3);
      for (let dx = -2; dx <= 2; dx++) {
        if (rx + dx >= 0 && rx + dx < tw.w) tw.set(rx + dx, y, 0, T.WATER);
      }
    }
  }
  addEncounterStyle(tw, spec.encounterStyle, T.MARBLE, rng.fork());
  processNotes(tw, rng.fork(), spec.notes);
};

// =====================================================================
// 7) COAST_CAVE — hybrid: coastal cliffs with cave entrance underneath
// =====================================================================

const recipeCoastCave: BiomeRecipe = (spec, rng, tw) => {
  const noise = new Noise2D(rng.fork());

  // Left half: water + beach
  for (let y = 0; y < tw.h; y++) {
    const shoreLine = Math.floor(tw.w * 0.35) + Math.round(noise.sample(y / 25, 0) * tw.w * 0.08);
    for (let x = 0; x < tw.w; x++) {
      if (x < shoreLine - 5) tw.set(x, y, 0, T.WATER);
      else if (x < shoreLine) tw.set(x, y, 0, T.SAND);
      else tw.set(x, y, 0, T.GRASS);
    }
  }

  // Right half: cliff face rising — stacked stone
  for (let y = 0; y < tw.h; y++) {
    for (let x = Math.floor(tw.w * 0.55); x < tw.w; x++) {
      const h = Math.round((x - tw.w * 0.55) / (tw.w * 0.45) * Math.min(tw.d - 1, 6));
      for (let z = 0; z <= h; z++) tw.set(x, y, z, T.STONE);
    }
  }

  // Cave entrance carved into cliff
  const caveCx = Math.floor(tw.w * 0.65);
  const caveCy = Math.floor(tw.h * 0.5);
  const caveR = rng.int(8, 14);

  // Carve interior with cellular automata
  const caveGrid = initCaveGrid(rng, caveR * 2 + 4, caveR * 2 + 4, 0.42);
  const caveSm = cellularAutomata(caveGrid, caveR * 2 + 4, caveR * 2 + 4, 5);
  for (let dy = -caveR; dy <= caveR; dy++) {
    for (let dx = -caveR; dx <= caveR; dx++) {
      const ci = (dx + caveR + 2) + (dy + caveR + 2) * (caveR * 2 + 4);
      if (!caveSm[ci]) {
        const nx = caveCx + dx, ny = caveCy + dy;
        if (nx >= 0 && nx < tw.w && ny >= 0 && ny < tw.h) {
          tw.set(nx, ny, 0, T.DARK);
          for (let z = 1; z < tw.d; z++) tw.set(nx, ny, z, T.VOID);
        }
      }
    }
  }

  addClutter(tw, spec.clutter, T.STONE, rng.fork());
  processNotes(tw, rng.fork(), spec.notes);
};

// =====================================================================
// 8) MIXED ARENA — chokepoint ring with varied terrain zones
// =====================================================================

const recipeMixedArena: BiomeRecipe = (spec, rng, tw) => {
  const noise = new Noise2D(rng.fork());
  const cx = Math.floor(tw.w / 2), cy = Math.floor(tw.h / 2);

  // Base: stone arena floor
  stampRect(tw, 0, 0, tw.w - 1, tw.h - 1, 0, T.STONE);

  // Outer ring wall
  const outerR = Math.min(tw.w, tw.h) * 0.45;
  const innerR = outerR - rng.int(4, 8);
  for (let y = 0; y < tw.h; y++) {
    for (let x = 0; x < tw.w; x++) {
      const dx = x - cx, dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > outerR) {
        tw.set(x, y, 0, T.VOID);
      } else if (dist > innerR) {
        // Wall ring — stacked stone
        for (let z = 0; z < Math.min(tw.d, 3); z++) tw.set(x, y, z, T.STONE);
      }
    }
  }

  // 4 chokepoint entrances in cardinal directions
  const gateWidth = rng.int(3, 5);
  for (const [gdx, gdy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    for (let r = Math.floor(innerR) - 2; r <= Math.floor(outerR) + 2; r++) {
      for (let g = -gateWidth; g <= gateWidth; g++) {
        const gx = cx + gdx * r + gdy * g;
        const gy = cy + gdy * r + gdx * g;
        if (gx >= 0 && gx < tw.w && gy >= 0 && gy < tw.h) {
          tw.set(gx, gy, 0, T.DIRT);
          for (let z = 1; z < tw.d; z++) tw.set(gx, gy, z, T.VOID);
        }
      }
    }
  }

  // 4 terrain zones inside the arena (quadrants)
  const zoneR = Math.floor(innerR * 0.55);
  const zones = [
    { ox: -zoneR / 2, oy: -zoneR / 2, type: T.SAND },
    { ox: zoneR / 2, oy: -zoneR / 2, type: T.ICE },
    { ox: -zoneR / 2, oy: zoneR / 2, type: T.LAVA },
    { ox: zoneR / 2, oy: zoneR / 2, type: T.SWAMP },
  ];
  for (const zone of zones) {
    const zcx = cx + Math.round(zone.ox);
    const zcy = cy + Math.round(zone.oy);
    const zr = Math.floor(zoneR * 0.4);
    for (let dy = -zr; dy <= zr; dy++) {
      for (let dx = -zr; dx <= zr; dx++) {
        if (dx * dx + dy * dy > zr * zr) continue;
        const nx = zcx + dx, ny = zcy + dy;
        if (nx >= 0 && nx < tw.w && ny >= 0 && ny < tw.h && tw.get(nx, ny, 0) === T.STONE) {
          tw.set(nx, ny, 0, zone.type);
        }
      }
    }
  }

  // Center platform
  stampCircle(tw, cx, cy, rng.int(4, 7), 0, T.MARBLE);

  addEncounterStyle(tw, "chokepoints", T.STONE, rng.fork());
  processNotes(tw, rng.fork(), spec.notes);
};

// =====================================================================
// Registry
// =====================================================================

export const BIOME_RECIPES: Record<string, BiomeRecipe> = {
  beach: recipeBeach,
  cave: recipeCave,
  village: recipeVillage,
  mountain_pass: recipeMountainPass,
  forest: recipeForest,
  swamp: recipeSwamp,
  ruins: recipeRuins,
  desert: recipeDesert,
  arctic: recipeArctic,
  volcano: recipeVolcano,
  ship: recipeShip,
  city_streets: recipeCityStreets,
  coast_cave: recipeCoastCave,
  mixed_arena: recipeMixedArena,
};
