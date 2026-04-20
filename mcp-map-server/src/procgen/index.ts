/**
 * Procedural Map Generation Engine — entry point.
 *
 * Deterministic: same MapSpec + same seed => identical output bytes.
 *
 * Pipeline:
 *   1. Create terrain Uint8Array
 *   2. Run biome recipe (writes terrain)
 *   3. Validate (reachability, open area, spawn candidates)
 *   4. Retry with seed+1..seed+k if invalid (bounded)
 *   5. Encode to base64 for snapshot
 */

import type { MapSpec } from "@dnd-map/shared";
import { SeededRNG } from "./rng.js";
import { BIOME_RECIPES } from "./biomes.js";
import { createTerrainWriter, createSparseTerrainWriter, floodFillCount, findOpenCell, findSpawnCandidates } from "./primitives.js";
import {
  encodeU8ToBase64,
  SparseChunkMap,
  DEFAULT_CHUNK_DIMS,
  DENSE_VOLUME_LIMIT,
  encodeChunk,
  type ChunkDims,
} from "@dnd-map/shared";

export { SeededRNG } from "./rng.js";
export { Noise2D, Noise3D } from "./noise.js";
export { BIOME_RECIPES } from "./biomes.js";
export * from "./primitives.js";

// ---------------------------------------------------------------------------
// Generation result
// ---------------------------------------------------------------------------

export interface EncodedChunkEntry {
  cx: number;
  cy: number;
  cz: number;
  enc: string;
  b64: string;
}

export interface GenerationResult {
  terrain: Uint8Array;
  terrainB64: string;
  fogB64: string;
  meta: { w: number; h: number; d: number };
  seed: number;
  /** Number of retries needed (0 = first attempt succeeded). */
  retries: number;
  /** Whether the map passed validation. */
  valid: boolean;
  /** Validation details. */
  validation: {
    reachableCells: number;
    totalOpenCells: number;
    spawnCandidates: number;
    reachabilityRatio: number;
  };
  /** Pre-encoded terrain chunks (present for large maps above DENSE_VOLUME_LIMIT). */
  chunkMeta?: ChunkDims;
  terrainChunks?: EncodedChunkEntry[];
  fogChunks?: EncodedChunkEntry[];
}

// ---------------------------------------------------------------------------
// Validation thresholds
// ---------------------------------------------------------------------------

const MIN_REACHABILITY_RATIO = 0.3; // At least 30% of open cells reachable from one point
const MIN_SPAWN_CANDIDATES = 4;
const MAX_RETRIES = 10;

// ---------------------------------------------------------------------------
// Core generation function
// ---------------------------------------------------------------------------

/**
 * Generate a map from a MapSpec. Deterministic for the same spec.
 * Retries with incrementing seed if validation fails.
 */
export function generateMap(spec: MapSpec): GenerationResult {
  const recipe = BIOME_RECIPES[spec.biome];
  if (!recipe) {
    throw new Error(`Unknown biome: ${spec.biome}`);
  }

  let currentSeed = spec.seed;

  for (let retry = 0; retry <= MAX_RETRIES; retry++) {
    const result = generateOnce({ ...spec, seed: currentSeed });

    if (result.valid || retry === MAX_RETRIES) {
      return { ...result, retries: retry };
    }

    currentSeed = spec.seed + retry + 1;
  }

  // Unreachable, but TypeScript needs it
  return { ...generateOnce(spec), retries: MAX_RETRIES };
}

function generateOnce(spec: MapSpec): Omit<GenerationResult, "retries"> {
  const { w, h, d, seed, biome } = spec;
  const vol = w * h * d;
  const useSparse = vol > DENSE_VOLUME_LIMIT;

  let terrain: Uint8Array;
  let tw: ReturnType<typeof createTerrainWriter>;
  let terrainMap: SparseChunkMap | null = null;

  if (useSparse) {
    // Large map: use SparseChunkMap backing (no monolithic allocation)
    terrainMap = new SparseChunkMap(w, h, d, DEFAULT_CHUNK_DIMS, 0);
    tw = createSparseTerrainWriter(terrainMap, w, h, d);
    terrain = new Uint8Array(0); // empty sentinel
  } else {
    // Small map: dense Uint8Array
    terrain = new Uint8Array(vol);
    tw = createTerrainWriter(terrain, w, h, d);
  }

  // Run recipe
  const rng = new SeededRNG(seed);
  const recipe = BIOME_RECIPES[biome];
  recipe(spec, rng, tw);

  // Validate
  const validation = validateMap(tw);
  const valid = validation.reachabilityRatio >= MIN_REACHABILITY_RATIO
    && validation.spawnCandidates >= MIN_SPAWN_CANDIDATES;

  // Encode output
  if (useSparse && terrainMap) {
    // Large map: encode chunks directly from SparseChunkMap
    const dims = DEFAULT_CHUNK_DIMS;
    const terrainChunks: EncodedChunkEntry[] = [];
    terrainMap.forEachChunk((cx, cy, cz, data) => {
      const encoded = encodeChunk(data, dims.cw, dims.ch, dims.cd);
      terrainChunks.push({
        cx, cy, cz,
        enc: encoded.encodingName,
        b64: encodeU8ToBase64(encoded.wireBytes),
      });
    });
    // Fog is all-hidden (default 0), so no fog chunks needed
    return {
      terrain,
      terrainB64: "",
      fogB64: "",
      meta: { w, h, d },
      seed,
      valid,
      validation,
      chunkMeta: { ...dims },
      terrainChunks,
      fogChunks: [],
    };
  } else {
    // Small map: dense base64
    return {
      terrain,
      terrainB64: encodeU8ToBase64(terrain),
      fogB64: encodeU8ToBase64(new Uint8Array(vol)),
      meta: { w, h, d },
      seed,
      valid,
      validation,
    };
  }
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function validateMap(tw: ReturnType<typeof createTerrainWriter>): GenerationResult["validation"] {
  // Count total open cells on z=0 (terrain > 0 means something is there,
  // but for walkability we consider terrain !== wall-like values)
  // For simplicity: any non-void cell on z=0 is "open"
  const isOpen = (t: number) => t > 0;

  let totalOpen = 0;
  for (let y = 0; y < tw.h; y++) {
    for (let x = 0; x < tw.w; x++) {
      if (isOpen(tw.get(x, y, 0))) totalOpen++;
    }
  }

  if (totalOpen === 0) {
    return { reachableCells: 0, totalOpenCells: 0, spawnCandidates: 0, reachabilityRatio: 0 };
  }

  // Find first open cell and flood fill from it
  const start = findOpenCell(tw, 0, isOpen);
  const reachable = start
    ? floodFillCount(tw, start[0], start[1], 0, isOpen)
    : 0;

  // Count spawn candidates
  const spawns = findSpawnCandidates(tw, 0, isOpen, 3, 100);

  return {
    reachableCells: reachable,
    totalOpenCells: totalOpen,
    spawnCandidates: spawns.length,
    reachabilityRatio: reachable / totalOpen,
  };
}

// ---------------------------------------------------------------------------
// Quick seed generator
// ---------------------------------------------------------------------------

export function randomSeed(): number {
  return Math.floor(Math.random() * 0x7fffffff);
}
