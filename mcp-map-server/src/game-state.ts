/**
 * Authoritative 3D grid game state.
 *
 * Coordinate system: integer cells (x, y, z) where
 *   0 <= x < width, 0 <= y < height, 0 <= z < depth.
 *
 * Data structures:
 *   terrain: Uint8Array(w*h*d) — terrain type per cell (0 = default/void)
 *   fog:     Uint8Array(w*h*d) — 0 = hidden, 1 = revealed
 *   obstacles: Map<id, Obstacle> — box entities that block movement
 *   blockedCells: Uint8Array(w*h*d) — derived from obstacles, rebuilt on change
 *
 * Index helper: idx(x,y,z) = x + y*w + z*w*h
 *   This layout groups each z-slice contiguously for efficient per-slice ops.
 *
 * Movement is single-cell Manhattan increments: |dx|+|dy|+|dz| === 1.
 * Z-axis movement requires token.fly === true.
 *
 * Jump rules (MOVE_TOKEN_DIR with jumpHeight):
 *   - If adjacent cell is blocked by obstacle, attempt jump.
 *   - Landing = adjacent + same direction (2 cells from origin).
 *   - Obstacle height at adjacent = max obstacle.size.d spanning that cell.
 *   - Jump succeeds if obstacle height (in cells) <= jumpHeight / 5
 *     (jumpHeight is in feet, 1 cell = 5ft).
 *   - Landing must be in bounds, not blocked, not occupied.
 */

import { nanoid } from "nanoid";
import type { RejectReason } from "@dnd-map/shared";
import {
  SparseChunkMap,
  DEFAULT_CHUNK_DIMS,
  DENSE_VOLUME_LIMIT,
  encodeChunk,
  decodeChunk,
  encodeU8ToBase64 as codecEncodeB64,
  decodeBase64ToU8 as codecDecodeB64,
  type ChunkDims,
} from "@dnd-map/shared";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Canonical token shape enum — procedural meshes, no external assets.
 *  Grouped: Primitives, Humanoid Variants, Creature Types, Animals,
 *  Monster Body Plans, Utility Tokens. */
export type TokenShape =
  // --- Primitives ---
  | "cylinder"
  | "cube"
  // --- Humanoid Variants ---
  | "humanoid"
  | "biped"
  | "armored"
  | "robed"
  | "archer"
  | "assassin"
  | "brute"
  // --- Creature Types (D&D Bestiary) ---
  | "aberration"
  | "beast"
  | "celestial"
  | "construct"
  | "dragon"
  | "elemental"
  | "fey"
  | "fiend"
  | "giant"
  | "monstrosity"
  | "ooze"
  | "plant"
  | "undead"
  // --- Animals ---
  | "quadruped"
  | "bird"
  | "serpent"
  | "canine"
  | "feline"
  | "ursine"
  | "equine"
  | "bovine"
  | "simian"
  | "rodent"
  // --- Monster Body Plans ---
  | "insectoid"
  | "arachnid"
  | "crustacean"
  | "aquatic"
  | "amphibian"
  | "avian_humanoid"
  | "reptilian_humanoid"
  | "worm"
  | "slug"
  | "tentacled"
  | "multiheaded"
  | "winged"
  | "centaur"
  | "drider"
  | "golem"
  | "plant_treant"
  // --- Utility Tokens ---
  | "pc_marker"
  | "npc_marker"
  | "summon_minion"
  | "familiar"
  | "mount_vehicle"
  | "boss_legendary"
  | "objective_loot"
  | "trap_hazard"
  | "portal_pad"
  | "spawn_point";

export const TOKEN_SHAPES: TokenShape[] = [
  // Primitives
  "cylinder", "cube",
  // Humanoid Variants
  "humanoid", "biped", "armored", "robed", "archer", "assassin", "brute",
  // Creature Types
  "aberration", "beast", "celestial", "construct", "dragon",
  "elemental", "fey", "fiend", "giant", "monstrosity", "ooze", "plant", "undead",
  // Animals
  "quadruped", "bird", "serpent", "canine", "feline", "ursine", "equine", "bovine", "simian", "rodent",
  // Monster Body Plans
  "insectoid", "arachnid", "crustacean", "aquatic", "amphibian",
  "avian_humanoid", "reptilian_humanoid", "worm", "slug", "tentacled",
  "multiheaded", "winged", "centaur", "drider", "golem", "plant_treant",
  // Utility
  "pc_marker", "npc_marker", "summon_minion", "familiar", "mount_vehicle",
  "boss_legendary", "objective_loot", "trap_hazard", "portal_pad", "spawn_point",
];

export interface MapToken {
  id: string;
  name: string;
  color: string;
  fly: boolean;
  pos: Vec3;
  /** Size in feet. Default 5 (Medium). Tiny=2.5, Small/Medium=5, Large=10, Huge=15, Gargantuan=20+. */
  sizeFt: number;
  /** Visual shape preset. Default "cylinder". */
  shape: TokenShape;
  /** Jump level. Allows traversing terrain stacks up to this many layers. Default 0. */
  jump: number;
}

export interface MapMeta {
  w: number;
  h: number;
  d: number;
}

export interface SpawnOpts {
  name: string;
  color: string;
  fly?: boolean;
  at?: Partial<Vec3>;
  sizeFt?: number;
  shape?: TokenShape;
  jump?: number;
}

export interface Obstacle {
  id: string;
  pos: Vec3;
  size: { w: number; h: number; d: number };
  kind: string;
}

export interface TerrainUpdate {
  x: number;
  y: number;
  terrainType: number;
}

export interface FogUpdate {
  x: number;
  y: number;
  visible: boolean;
}

export type MoveResult =
  | { accepted: true }
  | { accepted: false; reason: RejectReason };

export type MoveTokenDirResult =
  | { accepted: true; to: Vec3; jumped: boolean }
  | { accepted: false; reason: RejectReason };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function cellKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

/** Flat index into w*h*d arrays. z-slices are contiguous. */
export function idx(x: number, y: number, z: number, w: number, h: number): number {
  return x + y * w + z * w * h;
}

/** Max cells for flood-fill budget to prevent abuse. */
const FLOOD_FILL_BUDGET = 20_000;

/** Hard cap on map volume — supports up to 500×500×500 grids. */
const MAX_MAP_VOLUME = 500 * 500 * 500;

/** Per-axis hard cap to prevent nonsensical single-axis abuse. */
const MAX_MAP_AXIS = 2000;

// ---------------------------------------------------------------------------
// Base64 encode/decode for Uint8Array (snapshot compression)
// ---------------------------------------------------------------------------

export function encodeU8ToBase64(u8: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < u8.length; i++) {
    binary += String.fromCharCode(u8[i]);
  }
  return btoa(binary);
}

export function decodeBase64ToU8(b64: string): Uint8Array {
  const binary = atob(b64);
  const u8 = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    u8[i] = binary.charCodeAt(i);
  }
  return u8;
}

// ---------------------------------------------------------------------------
// GameState
// ---------------------------------------------------------------------------

export class GameState {
  meta: MapMeta;
  readonly tokens: Map<string, MapToken> = new Map();
  readonly blocked: Set<string> = new Set();

  /** Terrain type per cell (0 = default). Dense array for small maps, empty sentinel for large. */
  terrain: Uint8Array;
  /** Fog per cell: 0 = hidden, 1 = revealed. Dense array for small maps, empty sentinel for large. */
  fog: Uint8Array;
  /** Obstacle entities by id. */
  readonly obstacles: Map<string, Obstacle> = new Map();
  /** Derived occupancy cache from obstacles. Dense for small maps, sparse for large. */
  blockedCells: Uint8Array;
  /** Custom terrain colors: index (16-255) → hex string. Synced via snapshot. */
  readonly customTerrainColors: Map<number, string> = new Map();
  /** Next available custom terrain color index. */
  private nextCustomTerrainIdx = 16;

  /** True when volume exceeds DENSE_VOLUME_LIMIT — uses SparseChunkMap backing. */
  private _sparse = false;
  /** Sparse terrain backing store (only allocated when _sparse === true). */
  private _terrainMap: SparseChunkMap | null = null;
  /** Sparse fog backing store (only allocated when _sparse === true). */
  private _fogMap: SparseChunkMap | null = null;
  /** Sparse blockedCells backing store (only allocated when _sparse === true). */
  private _blockedMap: SparseChunkMap | null = null;

  /** Encoding cache: content hash → { enc, b64 }. Avoids re-encoding unchanged chunks on snapshot(). */
  private _encodeCache: Map<number, { enc: string; b64: string }> = new Map();

  constructor(w: number, h: number, d: number = 1) {
    if (w < 1 || h < 1 || d < 1) throw new RangeError(`Map dimensions must be >= 1 (got ${w}x${h}x${d})`);
    if (w > MAX_MAP_AXIS || h > MAX_MAP_AXIS || d > MAX_MAP_AXIS) {
      throw new RangeError(`Map axis exceeds ${MAX_MAP_AXIS} (got ${w}x${h}x${d})`);
    }
    if (w * h * d > MAX_MAP_VOLUME) {
      throw new RangeError(`Map volume ${w}*${h}*${d} = ${w * h * d} exceeds MAX_MAP_VOLUME (${MAX_MAP_VOLUME})`);
    }
    this.meta = { w, h, d };
    const vol = w * h * d;
    if (vol > DENSE_VOLUME_LIMIT) {
      // Large map: use SparseChunkMap backing. Dense fields are empty sentinels.
      this._sparse = true;
      this._terrainMap = new SparseChunkMap(w, h, d, DEFAULT_CHUNK_DIMS, 0);
      this._fogMap = new SparseChunkMap(w, h, d, DEFAULT_CHUNK_DIMS, 0);
      this._blockedMap = new SparseChunkMap(w, h, d, DEFAULT_CHUNK_DIMS, 0);
      this.terrain = new Uint8Array(0);
      this.fog = new Uint8Array(0);
      this.blockedCells = new Uint8Array(0);
    } else {
      // Small map: dense arrays (backward compatible, fast)
      this._sparse = false;
      this.terrain = new Uint8Array(vol);
      this.fog = new Uint8Array(vol);
      this.blockedCells = new Uint8Array(vol);
    }
  }

  /** Whether this GameState uses sparse (SparseChunkMap) backing. */
  get isSparse(): boolean { return this._sparse; }

  // -----------------------------------------------------------------------
  // Voxel accessors — abstract over dense vs sparse backing
  // -----------------------------------------------------------------------

  getTerrain(x: number, y: number, z: number): number {
    if (this._terrainMap) return this._terrainMap.get(x, y, z);
    return this.terrain[this.idx(x, y, z)];
  }

  setTerrain(x: number, y: number, z: number, value: number): void {
    if (this._terrainMap) { this._terrainMap.set(x, y, z, value); return; }
    this.terrain[this.idx(x, y, z)] = value;
  }

  getFog(x: number, y: number, z: number): number {
    if (this._fogMap) return this._fogMap.get(x, y, z);
    return this.fog[this.idx(x, y, z)];
  }

  setFog(x: number, y: number, z: number, value: number): void {
    if (this._fogMap) { this._fogMap.set(x, y, z, value); return; }
    this.fog[this.idx(x, y, z)] = value;
  }

  getBlockedCell(x: number, y: number, z: number): number {
    if (this._blockedMap) return this._blockedMap.get(x, y, z);
    return this.blockedCells[this.idx(x, y, z)];
  }

  private setBlockedCell(x: number, y: number, z: number, value: number): void {
    if (this._blockedMap) { this._blockedMap.set(x, y, z, value); return; }
    this.blockedCells[this.idx(x, y, z)] = value;
  }

  // -----------------------------------------------------------------------
  // Index helpers
  // -----------------------------------------------------------------------

  idx(x: number, y: number, z: number): number {
    return idx(x, y, z, this.meta.w, this.meta.h);
  }

  volume(): number {
    return this.meta.w * this.meta.h * this.meta.d;
  }

  // -----------------------------------------------------------------------
  // Queries
  // -----------------------------------------------------------------------

  inBounds(p: Vec3): boolean {
    return (
      Number.isInteger(p.x) && Number.isInteger(p.y) && Number.isInteger(p.z) &&
      p.x >= 0 && p.x < this.meta.w &&
      p.y >= 0 && p.y < this.meta.h &&
      p.z >= 0 && p.z < this.meta.d
    );
  }

  inBoundsXY(x: number, y: number, z: number): boolean {
    return x >= 0 && x < this.meta.w && y >= 0 && y < this.meta.h && z >= 0 && z < this.meta.d;
  }

  /** Bounds check allowing 0.5-step coordinates (for blocks and obstacles). */
  inBoundsHalfStep(p: Vec3): boolean {
    const isHalf = (v: number) => v >= 0 && (v * 2) % 1 === 0;
    return (
      isHalf(p.x) && isHalf(p.y) && isHalf(p.z) &&
      p.x >= 0 && p.x < this.meta.w &&
      p.y >= 0 && p.y < this.meta.h &&
      p.z >= 0 && p.z < this.meta.d
    );
  }

  /** Check if a cell is blocked by legacy blocks OR by obstacle occupancy cache OR by terrain stacking. */
  isBlocked(p: Vec3): boolean {
    if (this.blocked.has(cellKey(p.x, p.y, p.z))) return true;
    if (this.inBounds(p) && this.getBlockedCell(p.x, p.y, p.z) > 0) return true;
    // Terrain stacking: if terrain exists at (x,y,z) AND (x,y,z+1), the cell is an implicit wall
    if (this.isTerrainStacked(p)) return true;
    return false;
  }

  /**
   * Check if a cell has stacked terrain (terrain at z and z+1 at same x,y).
   * This creates an implicit wall/floor connection between the two z-levels.
   */
  isTerrainStacked(p: Vec3): boolean {
    if (p.z + 1 >= this.meta.d) return false;
    if (!this.inBoundsXY(p.x, p.y, p.z)) return false;
    const here = this.getTerrain(p.x, p.y, p.z);
    const above = this.getTerrain(p.x, p.y, p.z + 1);
    // Only stack if both levels have terrain AND are the same type/color
    return here > 0 && here === above;
  }

  /**
   * Count how many consecutive terrain-stacked layers exist starting from (x, y, z).
   * Returns 0 if cell is not terrain-stacked. Returns N if there are N stacked layers
   * (e.g., terrain at z, z+1 same type = 1 layer; z, z+1, z+2 all same = 2 layers).
   */
  terrainStackHeight(x: number, y: number, z: number): number {
    if (!this.inBoundsXY(x, y, z)) return 0;
    let layers = 0;
    let cz = z;
    while (cz + 1 < this.meta.d) {
      const here = this.getTerrain(x, y, cz);
      const above = this.getTerrain(x, y, cz + 1);
      if (here > 0 && here === above) {
        layers++;
        cz++;
      } else {
        break;
      }
    }
    return layers;
  }

  /**
   * Find the highest supported z-level at (x, y) starting from z and going downward.
   * z=0 is always supported (ground). A cell is supported if:
   *   - terrain exists at that z-level (terrain[x,y,z] > 0)
   *   - the cell directly below is solid (blocked by obstacle, block, or terrain stack)
   */
  findSupportedZ(x: number, y: number, z: number): number {
    for (let cz = z; cz > 0; cz--) {
      // Terrain at this level means there is a floor
      if (this.inBoundsXY(x, y, cz) && this.getTerrain(x, y, cz) > 0) return cz;
      // Cell below is solid — standing on top of something
      const bz = cz - 1;
      if (this.blocked.has(cellKey(x, y, bz))) return cz;
      if (this.inBoundsXY(x, y, bz) && this.getBlockedCell(x, y, bz) > 0) return cz;
      if (this.inBoundsXY(x, y, bz) && this.isTerrainStacked({ x, y, z: bz })) return cz;
    }
    return 0; // ground
  }

  isOccupied(p: Vec3, excludeId?: string): boolean {
    for (const t of this.tokens.values()) {
      if (excludeId && t.id === excludeId) continue;
      if (t.pos.x === p.x && t.pos.y === p.y && t.pos.z === p.z) return true;
    }
    return false;
  }

  isAdjacent(from: Vec3, to: Vec3): boolean {
    const dx = Math.abs(to.x - from.x);
    const dy = Math.abs(to.y - from.y);
    const dz = Math.abs(to.z - from.z);
    return dx + dy + dz === 1;
  }

  /**
   * Get the max obstacle height (in cells, size.d) at a given cell.
   * Scans all obstacles whose volume covers this cell.
   */
  obstacleHeightAt(p: Vec3): number {
    let maxH = 0;
    for (const obs of this.obstacles.values()) {
      const ox = obs.pos.x, oy = obs.pos.y, oz = obs.pos.z;
      if (
        p.x >= ox && p.x < ox + obs.size.w &&
        p.y >= oy && p.y < oy + obs.size.h &&
        p.z >= oz && p.z < oz + obs.size.d
      ) {
        maxH = Math.max(maxH, obs.size.d);
      }
    }
    return maxH;
  }

  // -----------------------------------------------------------------------
  // Obstacle occupancy cache
  // -----------------------------------------------------------------------

  /** Full rebuild of blockedCells from all obstacles. O(total obstacle volume). */
  rebuildBlockedCells(): void {
    if (this._blockedMap) {
      this._blockedMap.reset();
    } else {
      this.blockedCells.fill(0);
    }
    for (const obs of this.obstacles.values()) {
      this.markObstacleVolume(obs, 1);
    }
  }

  private markObstacleVolume(obs: Obstacle, val: number): void {
    const { w, h, d } = this.meta;
    for (let dz = 0; dz < obs.size.d; dz++) {
      for (let dy = 0; dy < obs.size.h; dy++) {
        for (let dx = 0; dx < obs.size.w; dx++) {
          const cx = obs.pos.x + dx;
          const cy = obs.pos.y + dy;
          const cz = obs.pos.z + dz;
          if (cx >= 0 && cx < w && cy >= 0 && cy < h && cz >= 0 && cz < d) {
            this.setBlockedCell(cx, cy, cz, val);
          }
        }
      }
    }
  }

  // -----------------------------------------------------------------------
  // Token mutations
  // -----------------------------------------------------------------------

  spawnToken(opts: SpawnOpts): MoveResult & { token?: MapToken } {
    const pos: Vec3 = {
      x: Math.max(0, Math.min(this.meta.w - 1, opts.at?.x ?? 0)),
      y: Math.max(0, Math.min(this.meta.h - 1, opts.at?.y ?? 0)),
      z: Math.max(0, Math.min(this.meta.d - 1, opts.at?.z ?? 0)),
    };

    if (this.isBlocked(pos)) {
      return { accepted: false, reason: "MOVE_BLOCKED" };
    }
    if (this.isOccupied(pos)) {
      return { accepted: false, reason: "MOVE_OCCUPIED" };
    }

    const token: MapToken = {
      id: nanoid(12),
      name: opts.name,
      color: opts.color,
      fly: opts.fly ?? false,
      pos,
      sizeFt: opts.sizeFt ?? 5,
      shape: opts.shape ?? "cylinder",
      jump: opts.jump ?? 0,
    };
    this.tokens.set(token.id, token);
    return { accepted: true, token };
  }

  moveToken(tokenId: string, to: Vec3): MoveResult {
    const token = this.tokens.get(tokenId);
    if (!token) return { accepted: false, reason: "TOKEN_NOT_FOUND" };
    if (!this.inBounds(to)) return { accepted: false, reason: "MOVE_OUT_OF_BOUNDS" };
    if (!this.isAdjacent(token.pos, to)) return { accepted: false, reason: "MOVE_NOT_ADJACENT" };

    const dz = to.z - token.pos.z;
    if (dz !== 0 && !token.fly) return { accepted: false, reason: "MOVE_NO_FLY" };

    if (this.isBlocked(to)) return { accepted: false, reason: "MOVE_BLOCKED" };
    if (this.isOccupied(to, tokenId)) return { accepted: false, reason: "MOVE_OCCUPIED" };

    token.pos = { ...to };
    return { accepted: true };
  }

  /**
   * Directional move with optional jump.
   * dir must have |dx|+|dy|+|dz| === 1.
   * jumpHeight is in feet (1 cell = 5ft).
   */
  moveTokenDir(
    tokenId: string,
    dir: { dx: number; dy: number; dz: number },
    jumpHeight?: number
  ): MoveTokenDirResult {
    const token = this.tokens.get(tokenId);
    if (!token) return { accepted: false, reason: "TOKEN_NOT_FOUND" };

    const manhattan = Math.abs(dir.dx) + Math.abs(dir.dy) + Math.abs(dir.dz);
    if (manhattan !== 1) return { accepted: false, reason: "MOVE_NOT_ADJACENT" };

    // Z movement requires fly
    if (dir.dz !== 0 && !token.fly) return { accepted: false, reason: "MOVE_NO_FLY" };

    const adjacent: Vec3 = {
      x: token.pos.x + dir.dx,
      y: token.pos.y + dir.dy,
      z: token.pos.z + dir.dz,
    };

    if (!this.inBounds(adjacent)) return { accepted: false, reason: "MOVE_OUT_OF_BOUNDS" };

    // Normal move if adjacent is free
    if (!this.isBlocked(adjacent) && !this.isOccupied(adjacent, tokenId)) {
      token.pos = { ...adjacent };
      // Gravity: non-flying tokens fall when moving horizontally to unsupported cells
      if (dir.dz === 0 && !token.fly && adjacent.z > 0) {
        const supportedZ = this.findSupportedZ(adjacent.x, adjacent.y, adjacent.z);
        if (supportedZ < adjacent.z) {
          // Fall level by level, stopping if occupied
          for (let cz = adjacent.z - 1; cz >= supportedZ; cz--) {
            if (this.isOccupied({ x: adjacent.x, y: adjacent.y, z: cz }, tokenId)) break;
            if (this.isBlocked({ x: adjacent.x, y: adjacent.y, z: cz })) break;
            token.pos.z = cz;
          }
        }
      }
      return { accepted: true, to: { ...token.pos }, jumped: false };
    }

    // Adjacent is blocked — attempt jump (only for horizontal moves, dz===0)
    if (dir.dz !== 0) {
      if (this.isBlocked(adjacent)) return { accepted: false, reason: "MOVE_BLOCKED" };
      return { accepted: false, reason: "MOVE_OCCUPIED" };
    }

    if (!this.isBlocked(adjacent)) {
      // Adjacent is occupied by a token, not blocked — can't jump over tokens
      return { accepted: false, reason: "MOVE_OCCUPIED" };
    }

    // If blocked by a legacy /block cell (Set-based), always reject — no jumping
    if (this.blocked.has(cellKey(adjacent.x, adjacent.y, adjacent.z))) {
      return { accepted: false, reason: "MOVE_BLOCKED" };
    }

    // --- Terrain-stack jump ---
    // If blocked by terrain stacking, token.jump determines max traversable stack height.
    // Token lands on TOP of the terrain stack (same x,y but higher z).
    const stackHeight = this.terrainStackHeight(adjacent.x, adjacent.y, adjacent.z);
    if (stackHeight > 0 && this.isTerrainStacked(adjacent)) {
      if (token.jump < 1 || token.jump < stackHeight) {
        return { accepted: false, reason: "MOVE_BLOCKED" };
      }
      // Land on top of the stack: z + stackHeight
      const landingZ = adjacent.z + stackHeight;
      const landing: Vec3 = { x: adjacent.x, y: adjacent.y, z: landingZ };
      if (!this.inBounds(landing)) return { accepted: false, reason: "MOVE_OUT_OF_BOUNDS" };
      if (this.isBlocked(landing)) return { accepted: false, reason: "MOVE_LANDING_BLOCKED" };
      if (this.isOccupied(landing, tokenId)) return { accepted: false, reason: "MOVE_LANDING_BLOCKED" };
      token.pos = { ...landing };
      return { accepted: true, to: { ...landing }, jumped: true };
    }

    // --- Obstacle jump ---
    // Adjacent is blocked by obstacle occupancy — check jump via jumpHeight (feet)
    const obstHeight = this.obstacleHeightAt(adjacent);
    const jumpCells = (jumpHeight ?? 0) / 5; // convert feet to cells

    if (obstHeight > jumpCells) {
      return { accepted: false, reason: "MOVE_JUMP_TOO_LOW" };
    }

    // Landing cell = one more step in same direction (jump OVER obstacle)
    const landing: Vec3 = {
      x: adjacent.x + dir.dx,
      y: adjacent.y + dir.dy,
      z: adjacent.z + dir.dz,
    };

    if (!this.inBounds(landing)) return { accepted: false, reason: "MOVE_OUT_OF_BOUNDS" };
    if (this.isBlocked(landing)) return { accepted: false, reason: "MOVE_LANDING_BLOCKED" };
    if (this.isOccupied(landing, tokenId)) return { accepted: false, reason: "MOVE_LANDING_BLOCKED" };

    token.pos = { ...landing };
    return { accepted: true, to: { ...landing }, jumped: true };
  }

  /**
   * Teleport a token to an arbitrary cell (debug command).
   * Skips adjacency check but still validates bounds, blocked, and occupied.
   */
  teleportToken(tokenId: string, to: Vec3): MoveResult {
    const token = this.tokens.get(tokenId);
    if (!token) return { accepted: false, reason: "TOKEN_NOT_FOUND" };
    if (!this.inBounds(to)) return { accepted: false, reason: "MOVE_OUT_OF_BOUNDS" };
    if (this.isBlocked(to)) return { accepted: false, reason: "MOVE_BLOCKED" };
    if (this.isOccupied(to, tokenId)) return { accepted: false, reason: "MOVE_OCCUPIED" };

    token.pos = { ...to };
    return { accepted: true };
  }

  /**
   * Find the nearest empty cell adjacent to `center`.
   * Searches x/y neighbors first (4-directional), then z neighbors (up/down).
   * Returns null if no adjacent cell is available.
   * `excludeId` is the token being teleported (excluded from occupancy check).
   */
  findNearestEmptyAdjacent(center: Vec3, excludeId?: string): Vec3 | null {
    // Search order: x/y adjacency first (more natural for 2D maps), then z
    const xyDeltas: [number, number, number][] = [
      [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0],   // cardinal
      [1, 1, 0], [1, -1, 0], [-1, 1, 0], [-1, -1, 0],  // diagonal
    ];
    const zDeltas: [number, number, number][] = [
      [0, 0, 1], [0, 0, -1],                            // above/below
    ];
    const allDeltas = [...xyDeltas, ...zDeltas];

    for (const [dx, dy, dz] of allDeltas) {
      const candidate: Vec3 = {
        x: center.x + dx,
        y: center.y + dy,
        z: center.z + dz,
      };
      if (!this.inBounds(candidate)) continue;
      if (this.isBlocked(candidate)) continue;
      if (this.isOccupied(candidate, excludeId)) continue;
      return candidate;
    }
    return null;
  }

  /**
   * Find a token by exact name (case-sensitive).
   * Returns the first match or null.
   */
  findTokenByName(name: string): MapToken | null {
    for (const t of this.tokens.values()) {
      if (t.name === name) return t;
    }
    return null;
  }

  /**
   * Set a token's fly flag.
   */
  setTokenFly(tokenId: string, fly: boolean): MoveResult {
    const token = this.tokens.get(tokenId);
    if (!token) return { accepted: false, reason: "TOKEN_NOT_FOUND" };
    token.fly = fly;
    return { accepted: true };
  }

  /**
   * Set a token's size in feet. Rounds up to nearest 5 (or 2.5 for Tiny).
   */
  setTokenSize(tokenId: string, sizeFt: number): MoveResult {
    const token = this.tokens.get(tokenId);
    if (!token) return { accepted: false, reason: "TOKEN_NOT_FOUND" };
    if (typeof sizeFt !== "number" || sizeFt <= 0) return { accepted: false, reason: "INVALID_PAYLOAD" };
    // Round up to nearest 5, but allow 2.5 for Tiny
    const rounded = sizeFt <= 2.5 ? 2.5 : Math.ceil(sizeFt / 5) * 5;
    token.sizeFt = rounded;
    return { accepted: true };
  }

  /**
   * Update a token's mutable properties (name, color, shape, jump).
   */
  updateToken(
    tokenId: string,
    updates: { name?: string; color?: string; shape?: TokenShape; jump?: number }
  ): MoveResult {
    const token = this.tokens.get(tokenId);
    if (!token) return { accepted: false, reason: "TOKEN_NOT_FOUND" };
    if (updates.name !== undefined) token.name = updates.name;
    if (updates.color !== undefined) token.color = updates.color;
    if (updates.shape !== undefined) token.shape = updates.shape;
    if (updates.jump !== undefined) token.jump = Math.max(0, Math.floor(updates.jump));
    return { accepted: true };
  }

  /**
   * Register a custom terrain color. Returns the index allocated (16-255).
   * If the color already exists, returns its existing index.
   * Returns -1 if palette is full (all 240 custom slots used).
   */
  registerTerrainColor(hex: string): number {
    // Check if color already registered
    for (const [idx, c] of this.customTerrainColors) {
      if (c.toLowerCase() === hex.toLowerCase()) return idx;
    }
    if (this.nextCustomTerrainIdx > 255) return -1; // palette full
    const allocated = this.nextCustomTerrainIdx++;
    this.customTerrainColors.set(allocated, hex);
    return allocated;
  }

  /**
   * Delete a token by ID.
   */
  deleteToken(tokenId: string): MoveResult {
    const token = this.tokens.get(tokenId);
    if (!token) return { accepted: false, reason: "TOKEN_NOT_FOUND" };
    this.tokens.delete(tokenId);
    return { accepted: true };
  }

  createBlock(x: number, y: number, z: number): boolean {
    const key = cellKey(x, y, z);
    if (this.blocked.has(key)) return false;
    this.blocked.add(key);
    return true;
  }

  clearBlock(x: number, y: number, z: number): boolean {
    return this.blocked.delete(cellKey(x, y, z));
  }

  // -----------------------------------------------------------------------
  // Terrain mutations
  // -----------------------------------------------------------------------

  /**
   * Paint terrain with brush mode (list of cells on a z-slice).
   * Returns only cells that actually changed.
   */
  paintTerrainBrush(z: number, terrainType: number, cells: { x: number; y: number }[]): TerrainUpdate[] {
    const updates: TerrainUpdate[] = [];
    for (const c of cells) {
      if (!this.inBoundsXY(c.x, c.y, z)) continue;
      if (this.getTerrain(c.x, c.y, z) !== terrainType) {
        this.setTerrain(c.x, c.y, z, terrainType);
        updates.push({ x: c.x, y: c.y, terrainType });
      }
    }
    return updates;
  }

  /**
   * Paint terrain with rect mode (fill rectangle on z-slice).
   * Returns only cells that actually changed.
   */
  paintTerrainRect(z: number, terrainType: number, x0: number, y0: number, x1: number, y1: number): TerrainUpdate[] {
    const updates: TerrainUpdate[] = [];
    const minX = Math.max(0, Math.min(x0, x1));
    const maxX = Math.min(this.meta.w - 1, Math.max(x0, x1));
    const minY = Math.max(0, Math.min(y0, y1));
    const maxY = Math.min(this.meta.h - 1, Math.max(y0, y1));
    if (z < 0 || z >= this.meta.d) return updates;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (this.getTerrain(x, y, z) !== terrainType) {
          this.setTerrain(x, y, z, terrainType);
          updates.push({ x, y, terrainType });
        }
      }
    }
    return updates;
  }

  /**
   * Flood-fill terrain from seed cell on a z-slice.
   * Fills cells matching the seed's original terrain type.
   * Returns changed cells. Capped by FLOOD_FILL_BUDGET.
   * Returns null if budget exceeded.
   */
  paintTerrainFill(z: number, terrainType: number, seedX: number, seedY: number): TerrainUpdate[] | null {
    if (!this.inBoundsXY(seedX, seedY, z)) return [];
    const target = this.getTerrain(seedX, seedY, z);
    if (target === terrainType) return []; // no-op

    const updates: TerrainUpdate[] = [];
    const visited = new Set<string>();
    const queue: [number, number][] = [[seedX, seedY]];
    visited.add(`${seedX},${seedY}`);

    while (queue.length > 0) {
      if (updates.length >= FLOOD_FILL_BUDGET) return null; // budget exceeded
      const [cx, cy] = queue.shift()!;
      this.setTerrain(cx, cy, z, terrainType);
      updates.push({ x: cx, y: cy, terrainType });

      for (const [nx, ny] of [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]]) {
        if (nx < 0 || nx >= this.meta.w || ny < 0 || ny >= this.meta.h) continue;
        const key = `${nx},${ny}`;
        if (visited.has(key)) continue;
        if (this.getTerrain(nx, ny, z) !== target) continue;
        visited.add(key);
        queue.push([nx, ny]);
      }
    }

    return updates;
  }

  // -----------------------------------------------------------------------
  // Fog mutations
  // -----------------------------------------------------------------------

  /**
   * Paint fog with brush mode. visibility: true=reveal, false=hide.
   * Returns only cells that actually changed.
   */
  paintFogBrush(z: number, visible: boolean, cells: { x: number; y: number }[]): FogUpdate[] {
    const val = visible ? 1 : 0;
    const updates: FogUpdate[] = [];
    for (const c of cells) {
      if (!this.inBoundsXY(c.x, c.y, z)) continue;
      if (this.getFog(c.x, c.y, z) !== val) {
        this.setFog(c.x, c.y, z, val);
        updates.push({ x: c.x, y: c.y, visible });
      }
    }
    return updates;
  }

  /**
   * Paint fog with rect mode.
   * Returns only cells that actually changed.
   */
  paintFogRect(z: number, visible: boolean, x0: number, y0: number, x1: number, y1: number): FogUpdate[] {
    const val = visible ? 1 : 0;
    const updates: FogUpdate[] = [];
    const minX = Math.max(0, Math.min(x0, x1));
    const maxX = Math.min(this.meta.w - 1, Math.max(x0, x1));
    const minY = Math.max(0, Math.min(y0, y1));
    const maxY = Math.min(this.meta.h - 1, Math.max(y0, y1));
    if (z < 0 || z >= this.meta.d) return updates;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (this.getFog(x, y, z) !== val) {
          this.setFog(x, y, z, val);
          updates.push({ x, y, visible });
        }
      }
    }
    return updates;
  }

  // -----------------------------------------------------------------------
  // Obstacle mutations
  // -----------------------------------------------------------------------

  /**
   * Create an obstacle. Validates bounds. Returns obstacle or reject.
   */
  createObstacle(pos: Vec3, size: { w: number; h: number; d: number }, kind: string): MoveResult & { obstacle?: Obstacle } {
    // Validate entire volume is in bounds
    if (
      pos.x < 0 || pos.y < 0 || pos.z < 0 ||
      pos.x + size.w > this.meta.w ||
      pos.y + size.h > this.meta.h ||
      pos.z + size.d > this.meta.d
    ) {
      return { accepted: false, reason: "OBSTACLE_OUT_OF_BOUNDS" };
    }

    const obstacle: Obstacle = {
      id: nanoid(12),
      pos: { ...pos },
      size: { ...size },
      kind,
    };
    this.obstacles.set(obstacle.id, obstacle);
    this.rebuildBlockedCells();
    return { accepted: true, obstacle };
  }

  /**
   * Update an obstacle's pos/size/kind. Returns updated obstacle or reject.
   */
  updateObstacle(
    id: string,
    updates: { pos?: Vec3; size?: { w: number; h: number; d: number }; kind?: string }
  ): MoveResult & { obstacle?: Obstacle } {
    const obs = this.obstacles.get(id);
    if (!obs) return { accepted: false, reason: "OBSTACLE_NOT_FOUND" };

    const newPos = updates.pos ?? obs.pos;
    const newSize = updates.size ?? obs.size;
    const newKind = updates.kind ?? obs.kind;

    // Validate new volume in bounds
    if (
      newPos.x < 0 || newPos.y < 0 || newPos.z < 0 ||
      newPos.x + newSize.w > this.meta.w ||
      newPos.y + newSize.h > this.meta.h ||
      newPos.z + newSize.d > this.meta.d
    ) {
      return { accepted: false, reason: "OBSTACLE_OUT_OF_BOUNDS" };
    }

    obs.pos = { ...newPos };
    obs.size = { ...newSize };
    obs.kind = newKind;
    this.rebuildBlockedCells();
    return { accepted: true, obstacle: { ...obs, pos: { ...obs.pos }, size: { ...obs.size } } };
  }

  /**
   * Delete an obstacle by id. Returns success or reject.
   */
  deleteObstacle(id: string): MoveResult {
    if (!this.obstacles.has(id)) return { accepted: false, reason: "OBSTACLE_NOT_FOUND" };
    this.obstacles.delete(id);
    this.rebuildBlockedCells();
    return { accepted: true };
  }

  // -----------------------------------------------------------------------
  // Map resize
  // -----------------------------------------------------------------------

  /**
   * Resize map dimensions. Copies overlapping region.
   * anchor="origin" keeps (0,0,0) corner aligned.
   * anchor="center" offsets old data to center of new volume.
   * preserve="crop" removes out-of-bounds entities.
   * preserve="expand_with_default" fills new cells with defaultTerrain.
   * Tokens are clamped into new bounds.
   * Obstacles that extend out of bounds are removed.
   * Returns false if new size exceeds MAX_MAP_VOLUME.
   */
  resizeMap(
    newW: number,
    newH: number,
    newD: number,
    anchor: "origin" | "center",
    _preserve: "crop" | "expand_with_default",
    defaultTerrain: number = 0
  ): boolean {
    if (newW < 1 || newH < 1 || newD < 1) return false;
    if (newW > MAX_MAP_AXIS || newH > MAX_MAP_AXIS || newD > MAX_MAP_AXIS) return false;
    if (newW * newH * newD > MAX_MAP_VOLUME) return false;

    const oldW = this.meta.w, oldH = this.meta.h, oldD = this.meta.d;
    this._encodeCache.clear();

    // Capture old backing store references before reassignment
    const oldTerrain = this.terrain;
    const oldFog = this.fog;
    const oldTerrainMap = this._terrainMap;
    const oldFogMap = this._fogMap;

    const oldGetTerrain = (x: number, y: number, z: number): number => {
      if (oldTerrainMap) return oldTerrainMap.get(x, y, z);
      return oldTerrain[idx(x, y, z, oldW, oldH)];
    };
    const oldGetFog = (x: number, y: number, z: number): number => {
      if (oldFogMap) return oldFogMap.get(x, y, z);
      return oldFog[idx(x, y, z, oldW, oldH)];
    };

    // Compute offset for old data in new grid
    let offX = 0, offY = 0, offZ = 0;
    if (anchor === "center") {
      offX = Math.floor((newW - oldW) / 2);
      offY = Math.floor((newH - oldH) / 2);
      offZ = Math.floor((newD - oldD) / 2);
    }

    // Allocate new backing store
    const newVol = newW * newH * newD;
    if (newVol > DENSE_VOLUME_LIMIT) {
      this._sparse = true;
      this._terrainMap = new SparseChunkMap(newW, newH, newD, DEFAULT_CHUNK_DIMS, 0);
      this._fogMap = new SparseChunkMap(newW, newH, newD, DEFAULT_CHUNK_DIMS, 0);
      this._blockedMap = new SparseChunkMap(newW, newH, newD, DEFAULT_CHUNK_DIMS, 0);
      this.terrain = new Uint8Array(0);
      this.fog = new Uint8Array(0);
      this.blockedCells = new Uint8Array(0);
    } else {
      this._sparse = false;
      this._terrainMap = null;
      this._fogMap = null;
      this._blockedMap = null;
      this.terrain = new Uint8Array(newVol);
      this.fog = new Uint8Array(newVol);
      this.blockedCells = new Uint8Array(newVol);
    }

    // Fill defaults for new dense terrain
    if (!this._sparse && defaultTerrain !== 0) this.terrain.fill(defaultTerrain);
    // For sparse: defaultTerrain fill would require writing every cell — skip for now
    // (sparse maps default to 0; defaultTerrain fill on sparse is a rare edge case)

    // Update meta BEFORE copy loop (setTerrain/setFog need correct meta)
    this.meta.w = newW;
    this.meta.h = newH;
    this.meta.d = newD;

    // Copy overlap region using accessors
    for (let oz = 0; oz < oldD; oz++) {
      const nz = oz + offZ;
      if (nz < 0 || nz >= newD) continue;
      for (let oy = 0; oy < oldH; oy++) {
        const ny = oy + offY;
        if (ny < 0 || ny >= newH) continue;
        for (let ox = 0; ox < oldW; ox++) {
          const nx = ox + offX;
          if (nx < 0 || nx >= newW) continue;
          const tv = oldGetTerrain(ox, oy, oz);
          const fv = oldGetFog(ox, oy, oz);
          // Always copy terrain (even zeros) when defaultTerrain is non-zero,
          // because the new array was pre-filled with defaultTerrain
          if (tv !== defaultTerrain) this.setTerrain(nx, ny, nz, tv);
          if (fv !== 0) this.setFog(nx, ny, nz, fv);
        }
      }
    }

    // Clamp tokens into new bounds
    for (const t of this.tokens.values()) {
      t.pos.x = Math.max(0, Math.min(newW - 1, t.pos.x + offX));
      t.pos.y = Math.max(0, Math.min(newH - 1, t.pos.y + offY));
      t.pos.z = Math.max(0, Math.min(newD - 1, t.pos.z + offZ));
    }

    // Remove obstacles that don't fit; offset remaining
    for (const [id, obs] of this.obstacles) {
      obs.pos.x += offX;
      obs.pos.y += offY;
      obs.pos.z += offZ;
      if (
        obs.pos.x < 0 || obs.pos.y < 0 || obs.pos.z < 0 ||
        obs.pos.x + obs.size.w > newW ||
        obs.pos.y + obs.size.h > newH ||
        obs.pos.z + obs.size.d > newD
      ) {
        this.obstacles.delete(id);
      }
    }

    // Rebuild legacy blocked set with offset
    const oldBlocked = [...this.blocked];
    this.blocked.clear();
    for (const key of oldBlocked) {
      const [bx, by, bz] = key.split(",").map(Number);
      const nx = bx + offX, ny = by + offY, nz = bz + offZ;
      if (nx >= 0 && nx < newW && ny >= 0 && ny < newH && nz >= 0 && nz < newD) {
        this.blocked.add(cellKey(nx, ny, nz));
      }
    }

    this.rebuildBlockedCells();
    return true;
  }

  // -----------------------------------------------------------------------
  // Reset — clear all state back to empty map with same dimensions
  // -----------------------------------------------------------------------

  reset(): void {
    const vol = this.meta.w * this.meta.h * this.meta.d;
    this.tokens.clear();
    this.blocked.clear();
    this.obstacles.clear();
    this.customTerrainColors.clear();
    this.nextCustomTerrainIdx = 16;
    this._encodeCache.clear();
    if (vol > DENSE_VOLUME_LIMIT) {
      this._sparse = true;
      this._terrainMap = new SparseChunkMap(this.meta.w, this.meta.h, this.meta.d, DEFAULT_CHUNK_DIMS, 0);
      this._fogMap = new SparseChunkMap(this.meta.w, this.meta.h, this.meta.d, DEFAULT_CHUNK_DIMS, 0);
      this._blockedMap = new SparseChunkMap(this.meta.w, this.meta.h, this.meta.d, DEFAULT_CHUNK_DIMS, 0);
      this.terrain = new Uint8Array(0);
      this.fog = new Uint8Array(0);
      this.blockedCells = new Uint8Array(0);
    } else {
      this._sparse = false;
      this._terrainMap = null;
      this._fogMap = null;
      this._blockedMap = null;
      this.terrain = new Uint8Array(vol);
      this.fog = new Uint8Array(vol);
      this.blockedCells = new Uint8Array(vol);
    }
  }

  // -----------------------------------------------------------------------
  // Load from saved snapshot — replaces entire game state
  // -----------------------------------------------------------------------

  loadFromSnapshot(snap: {
    meta: MapMeta;
    tokens: MapToken[];
    blocked: string[];
    obstacles?: Obstacle[];
    terrainB64?: string;
    fogB64?: string;
    customTerrainColors?: Record<number, string>;
    chunkMeta?: ChunkDims;
    terrainChunks?: EncodedChunkEntry[];
    fogChunks?: EncodedChunkEntry[];
  }): void {
    this.meta = { ...snap.meta };
    this.tokens.clear();
    for (const t of snap.tokens) {
      this.tokens.set(t.id, { ...t, pos: { ...t.pos } });
    }
    this.blocked.clear();
    for (const k of snap.blocked) this.blocked.add(k);
    this._encodeCache.clear();
    const vol = snap.meta.w * snap.meta.h * snap.meta.d;

    // Set up backing mode based on volume
    if (vol > DENSE_VOLUME_LIMIT) {
      this._sparse = true;
      this._terrainMap = new SparseChunkMap(snap.meta.w, snap.meta.h, snap.meta.d, DEFAULT_CHUNK_DIMS, 0);
      this._fogMap = new SparseChunkMap(snap.meta.w, snap.meta.h, snap.meta.d, DEFAULT_CHUNK_DIMS, 0);
      this._blockedMap = new SparseChunkMap(snap.meta.w, snap.meta.h, snap.meta.d, DEFAULT_CHUNK_DIMS, 0);
      this.terrain = new Uint8Array(0);
      this.fog = new Uint8Array(0);
      this.blockedCells = new Uint8Array(0);
    } else {
      this._sparse = false;
      this._terrainMap = null;
      this._fogMap = null;
      this._blockedMap = null;
      this.terrain = new Uint8Array(vol);
      this.fog = new Uint8Array(vol);
      this.blockedCells = new Uint8Array(vol);
    }

    // Load terrain/fog: prefer chunked format if present, fall back to dense base64
    if (snap.chunkMeta && snap.terrainChunks && snap.fogChunks) {
      this._loadChunked(snap.chunkMeta, snap.terrainChunks, snap.fogChunks);
    } else if (!this._sparse) {
      // Dense base64 loading (only valid for small maps)
      if (snap.terrainB64) {
        const decoded = decodeBase64ToU8(snap.terrainB64);
        this.terrain.set(decoded.subarray(0, this.terrain.length));
      }
      if (snap.fogB64) {
        const decoded = decodeBase64ToU8(snap.fogB64);
        this.fog.set(decoded.subarray(0, this.fog.length));
      }
    }
    // (If sparse + dense base64 data: would need to load via monolithic; rare edge case)

    this.obstacles.clear();
    if (snap.obstacles) {
      for (const o of snap.obstacles) {
        this.obstacles.set(o.id, { ...o, pos: { ...o.pos }, size: { ...o.size } });
      }
    }
    this.customTerrainColors.clear();
    if (snap.customTerrainColors) {
      for (const [k, v] of Object.entries(snap.customTerrainColors)) {
        this.customTerrainColors.set(Number(k), v);
      }
      // Update nextCustomTerrainIdx to avoid collisions
      const maxIdx = Math.max(16, ...this.customTerrainColors.keys());
      this.nextCustomTerrainIdx = maxIdx + 1;
    }
    this.rebuildBlockedCells();
  }

  // -----------------------------------------------------------------------
  // Snapshot (for STATE_SNAPSHOT)
  // -----------------------------------------------------------------------

  snapshot(): GameSnapshot {
    const ctc: Record<number, string> = {};
    for (const [k, v] of this.customTerrainColors) ctc[k] = v;

    const base: GameSnapshot = {
      meta: { ...this.meta },
      tokens: [...this.tokens.values()].map((t) => ({ ...t, pos: { ...t.pos } })),
      blocked: [...this.blocked],
      obstacles: [...this.obstacles.values()].map((o) => ({
        ...o,
        pos: { ...o.pos },
        size: { ...o.size },
      })),
      terrainB64: "",
      fogB64: "",
      customTerrainColors: ctc,
    };

    const vol = this.volume();
    if (vol <= DENSE_VOLUME_LIMIT) {
      // Small map: dense base64 (backward compatible)
      base.terrainB64 = encodeU8ToBase64(this.terrain);
      base.fogB64 = encodeU8ToBase64(this.fog);
    } else {
      // Large map: chunked encoding
      const chunks = this._encodeChunked();
      base.chunkMeta = chunks.chunkMeta;
      base.terrainChunks = chunks.terrainChunks;
      base.fogChunks = chunks.fogChunks;
      // Omit dense arrays for large maps (empty strings signal "use chunks")
    }

    return base;
  }

  // -----------------------------------------------------------------------
  // Chunked encoding/decoding (for large maps)
  // -----------------------------------------------------------------------

  private _encodeChunked(): {
    chunkMeta: ChunkDims;
    terrainChunks: EncodedChunkEntry[];
    fogChunks: EncodedChunkEntry[];
  } {
    const dims = DEFAULT_CHUNK_DIMS;

    // Use internal SparseChunkMap directly if available; otherwise create from monolithic
    const terrainSrc = this._terrainMap
      ?? (() => { const m = new SparseChunkMap(this.meta.w, this.meta.h, this.meta.d, dims); m.loadFromMonolithic(this.terrain); return m; })();
    const fogSrc = this._fogMap
      ?? (() => { const m = new SparseChunkMap(this.meta.w, this.meta.h, this.meta.d, dims); m.loadFromMonolithic(this.fog); return m; })();

    const cache = this._encodeCache;

    const encodeWithCache = (src: SparseChunkMap): EncodedChunkEntry[] => {
      const entries: EncodedChunkEntry[] = [];
      src.forEachChunk((cx, cy, cz, data) => {
        const hash = src.chunkHash(cx, cy, cz);
        const cached = cache.get(hash);
        if (cached) {
          entries.push({ cx, cy, cz, enc: cached.enc, b64: cached.b64 });
          return;
        }
        const encoded = encodeChunk(data, dims.cw, dims.ch, dims.cd);
        const b64 = encodeU8ToBase64(encoded.wireBytes);
        cache.set(hash, { enc: encoded.encodingName, b64 });
        entries.push({ cx, cy, cz, enc: encoded.encodingName, b64 });
      });
      return entries;
    };

    const terrainChunks = encodeWithCache(terrainSrc);
    const fogChunks = encodeWithCache(fogSrc);

    return { chunkMeta: { ...dims }, terrainChunks, fogChunks };
  }

  private _loadChunked(
    chunkMeta: ChunkDims,
    terrainChunks: EncodedChunkEntry[],
    fogChunks: EncodedChunkEntry[],
  ): void {
    const dims = chunkMeta;

    if (this._sparse && this._terrainMap && this._fogMap) {
      // Sparse mode: load directly into internal SparseChunkMaps (no dense allocation)
      for (const tc of terrainChunks) {
        const wireBytes = decodeBase64ToU8(tc.b64);
        const data = decodeChunk(wireBytes, dims.cw, dims.ch, dims.cd);
        this._terrainMap.setChunkData(tc.cx, tc.cy, tc.cz, data);
      }
      for (const fc of fogChunks) {
        const wireBytes = decodeBase64ToU8(fc.b64);
        const data = decodeChunk(wireBytes, dims.cw, dims.ch, dims.cd);
        this._fogMap.setChunkData(fc.cx, fc.cy, fc.cz, data);
      }
    } else {
      // Dense mode: decode via intermediate SparseChunkMap → monolithic
      const sparse = new SparseChunkMap(this.meta.w, this.meta.h, this.meta.d, dims);
      for (const tc of terrainChunks) {
        const wireBytes = decodeBase64ToU8(tc.b64);
        const data = decodeChunk(wireBytes, dims.cw, dims.ch, dims.cd);
        sparse.setChunkData(tc.cx, tc.cy, tc.cz, data);
      }
      this.terrain = sparse.toMonolithic();

      const fogMap = new SparseChunkMap(this.meta.w, this.meta.h, this.meta.d, dims);
      for (const fc of fogChunks) {
        const wireBytes = decodeBase64ToU8(fc.b64);
        const data = decodeChunk(wireBytes, dims.cw, dims.ch, dims.cd);
        fogMap.setChunkData(fc.cx, fc.cy, fc.cz, data);
      }
      this.fog = fogMap.toMonolithic();
    }
  }

  // -----------------------------------------------------------------------
  // Performance stats (for Map Perf debug panel)
  // -----------------------------------------------------------------------

  perfStats(): MapPerfStats {
    const vol = this.volume();

    let terrainNonZero: number;
    let fogRevealed: number;
    let terrainBytes: number;
    let fogBytes: number;
    let blockedBytes: number;

    if (this._sparse) {
      // Sparse mode: count from SparseChunkMaps
      const tStats = this._terrainMap!.stats();
      const fStats = this._fogMap!.stats();
      const bStats = this._blockedMap!.stats();
      terrainBytes = tStats.allocatedBytes;
      fogBytes = fStats.allocatedBytes;
      blockedBytes = bStats.allocatedBytes;
      // Count non-zero by iterating allocated chunks
      terrainNonZero = 0;
      this._terrainMap!.forEachChunk((_cx, _cy, _cz, data) => {
        for (let i = 0; i < data.length; i++) { if (data[i] !== 0) terrainNonZero++; }
      });
      fogRevealed = 0;
      this._fogMap!.forEachChunk((_cx, _cy, _cz, data) => {
        for (let i = 0; i < data.length; i++) { if (data[i] !== 0) fogRevealed++; }
      });
    } else {
      // Dense mode: count from Uint8Arrays
      terrainNonZero = countNonZero(this.terrain);
      fogRevealed = countNonZero(this.fog);
      terrainBytes = this.terrain.byteLength;
      fogBytes = this.fog.byteLength;
      blockedBytes = this.blockedCells.byteLength;
    }

    return {
      mapDims: { ...this.meta },
      totalVolume: vol,
      terrainBytes,
      fogBytes,
      blockedCellsBytes: blockedBytes,
      terrainNonZeroCount: terrainNonZero,
      fogRevealedCount: fogRevealed,
      terrainSparsity: 1 - (terrainNonZero / Math.max(1, vol)),
      fogSparsity: 1 - (fogRevealed / Math.max(1, vol)),
      tokenCount: this.tokens.size,
      obstacleCount: this.obstacles.size,
      isChunkedThreshold: vol > DENSE_VOLUME_LIMIT,
    };
  }
}

// ---------------------------------------------------------------------------
// Snapshot types
// ---------------------------------------------------------------------------

export interface EncodedChunkEntry {
  cx: number;
  cy: number;
  cz: number;
  /** Encoding name: "pal", "rle", "seg", "raw" */
  enc: string;
  /** Base64-encoded wire bytes (header + payload). For JSON save files. */
  b64: string;
}

export interface GameSnapshot {
  meta: MapMeta;
  tokens: MapToken[];
  blocked: string[];
  obstacles: Obstacle[];
  /** Dense base64 terrain (small maps). Empty string if chunked. */
  terrainB64: string;
  /** Dense base64 fog (small maps). Empty string if chunked. */
  fogB64: string;
  customTerrainColors: Record<number, string>;
  /** Chunk dimensions. Present when using chunked format. */
  chunkMeta?: ChunkDims;
  /** Encoded terrain chunks. Present when using chunked format. */
  terrainChunks?: EncodedChunkEntry[];
  /** Encoded fog chunks. Present when using chunked format. */
  fogChunks?: EncodedChunkEntry[];
}

export interface MapPerfStats {
  mapDims: MapMeta;
  totalVolume: number;
  terrainBytes: number;
  fogBytes: number;
  blockedCellsBytes: number;
  terrainNonZeroCount: number;
  fogRevealedCount: number;
  terrainSparsity: number;
  fogSparsity: number;
  tokenCount: number;
  obstacleCount: number;
  isChunkedThreshold: boolean;
}

function countNonZero(arr: Uint8Array): number {
  let count = 0;
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] !== 0) count++;
  }
  return count;
}
