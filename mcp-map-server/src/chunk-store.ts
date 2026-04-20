/**
 * ChunkStore — chunked terrain/fog storage for huge maps.
 *
 * Maps larger than CHUNK_THRESHOLD_VOLUME use chunked storage instead of
 * monolithic Uint8Arrays. Each chunk is a fixed-size 3D block (default 32x32x32)
 * stored as a base64-encoded Uint8Array.
 *
 * The ChunkStore wraps a standard GameState and provides:
 *   - Automatic detection of huge maps (volume > threshold)
 *   - Chunk encoding/decoding with base64
 *   - Chunk-level dirty tracking for efficient snapshot updates
 *   - Backward-compatible: small maps still use monolithic terrainB64/fogB64
 *
 * Chunk coordinate system:
 *   cx = floor(x / cw), cy = floor(y / ch), cz = floor(z / cd)
 *   Local index within chunk: lx + ly*cw + lz*cw*ch
 */

import { CHUNK_THRESHOLD_VOLUME, DEFAULT_CHUNK_SIZE, type ChunkMeta } from "@dnd-map/shared";
import { encodeU8ToBase64, decodeBase64ToU8 } from "./game-state.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ChunkKey {
  cx: number;
  cy: number;
  cz: number;
}

export interface EncodedChunk {
  cx: number;
  cy: number;
  cz: number;
  b64: string;
}

export interface ChunkedSnapshot {
  chunkMeta: ChunkMeta;
  terrainChunks: EncodedChunk[];
  fogChunks: EncodedChunk[];
  chunksX: number;
  chunksY: number;
  chunksZ: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function chunkKeyStr(cx: number, cy: number, cz: number): string {
  return `${cx},${cy},${cz}`;
}

// ---------------------------------------------------------------------------
// ChunkStore
// ---------------------------------------------------------------------------

export class ChunkStore {
  readonly chunkMeta: ChunkMeta;
  readonly mapW: number;
  readonly mapH: number;
  readonly mapD: number;
  readonly chunksX: number;
  readonly chunksY: number;
  readonly chunksZ: number;
  readonly chunkVolume: number;

  private terrainChunks: Map<string, Uint8Array> = new Map();
  private fogChunks: Map<string, Uint8Array> = new Map();
  private dirtyTerrain: Set<string> = new Set();
  private dirtyFog: Set<string> = new Set();

  constructor(
    mapW: number,
    mapH: number,
    mapD: number,
    chunkMeta: ChunkMeta = DEFAULT_CHUNK_SIZE,
  ) {
    this.mapW = mapW;
    this.mapH = mapH;
    this.mapD = mapD;
    this.chunkMeta = { ...chunkMeta };
    this.chunksX = Math.ceil(mapW / chunkMeta.cw);
    this.chunksY = Math.ceil(mapH / chunkMeta.ch);
    this.chunksZ = Math.ceil(mapD / chunkMeta.cd);
    this.chunkVolume = chunkMeta.cw * chunkMeta.ch * chunkMeta.cd;

    // Initialize empty chunks
    for (let cz = 0; cz < this.chunksZ; cz++) {
      for (let cy = 0; cy < this.chunksY; cy++) {
        for (let cx = 0; cx < this.chunksX; cx++) {
          const key = chunkKeyStr(cx, cy, cz);
          this.terrainChunks.set(key, new Uint8Array(this.chunkVolume));
          this.fogChunks.set(key, new Uint8Array(this.chunkVolume));
        }
      }
    }
  }

  // -----------------------------------------------------------------------
  // Static factory — detect whether chunking is needed
  // -----------------------------------------------------------------------

  static isHugeMap(w: number, h: number, d: number): boolean {
    return w * h * d > CHUNK_THRESHOLD_VOLUME;
  }

  static estimateMemoryMB(w: number, h: number, d: number): number {
    return (w * h * d * 2) / (1024 * 1024); // terrain + fog
  }

  // -----------------------------------------------------------------------
  // Chunk coordinate helpers
  // -----------------------------------------------------------------------

  private chunkCoord(x: number, y: number, z: number): { cx: number; cy: number; cz: number; lx: number; ly: number; lz: number } {
    const { cw, ch, cd } = this.chunkMeta;
    const cx = Math.floor(x / cw);
    const cy = Math.floor(y / ch);
    const cz = Math.floor(z / cd);
    const lx = x - cx * cw;
    const ly = y - cy * ch;
    const lz = z - cz * cd;
    return { cx, cy, cz, lx, ly, lz };
  }

  private localIdx(lx: number, ly: number, lz: number): number {
    const { cw, ch } = this.chunkMeta;
    return lx + ly * cw + lz * cw * ch;
  }

  // -----------------------------------------------------------------------
  // Get/Set terrain
  // -----------------------------------------------------------------------

  getTerrain(x: number, y: number, z: number): number {
    if (x < 0 || x >= this.mapW || y < 0 || y >= this.mapH || z < 0 || z >= this.mapD) return 0;
    const { cx, cy, cz, lx, ly, lz } = this.chunkCoord(x, y, z);
    const chunk = this.terrainChunks.get(chunkKeyStr(cx, cy, cz));
    if (!chunk) return 0;
    return chunk[this.localIdx(lx, ly, lz)];
  }

  setTerrain(x: number, y: number, z: number, value: number): void {
    if (x < 0 || x >= this.mapW || y < 0 || y >= this.mapH || z < 0 || z >= this.mapD) return;
    const { cx, cy, cz, lx, ly, lz } = this.chunkCoord(x, y, z);
    const key = chunkKeyStr(cx, cy, cz);
    const chunk = this.terrainChunks.get(key);
    if (!chunk) return;
    chunk[this.localIdx(lx, ly, lz)] = value;
    this.dirtyTerrain.add(key);
  }

  // -----------------------------------------------------------------------
  // Get/Set fog
  // -----------------------------------------------------------------------

  getFog(x: number, y: number, z: number): number {
    if (x < 0 || x >= this.mapW || y < 0 || y >= this.mapH || z < 0 || z >= this.mapD) return 0;
    const { cx, cy, cz, lx, ly, lz } = this.chunkCoord(x, y, z);
    const chunk = this.fogChunks.get(chunkKeyStr(cx, cy, cz));
    if (!chunk) return 0;
    return chunk[this.localIdx(lx, ly, lz)];
  }

  setFog(x: number, y: number, z: number, value: number): void {
    if (x < 0 || x >= this.mapW || y < 0 || y >= this.mapH || z < 0 || z >= this.mapD) return;
    const { cx, cy, cz, lx, ly, lz } = this.chunkCoord(x, y, z);
    const key = chunkKeyStr(cx, cy, cz);
    const chunk = this.fogChunks.get(key);
    if (!chunk) return;
    chunk[this.localIdx(lx, ly, lz)] = value;
    this.dirtyFog.add(key);
  }

  // -----------------------------------------------------------------------
  // Bulk load from monolithic arrays (for migration from non-chunked)
  // -----------------------------------------------------------------------

  loadFromMonolithic(terrain: Uint8Array, fog: Uint8Array): void {
    for (let z = 0; z < this.mapD; z++) {
      for (let y = 0; y < this.mapH; y++) {
        for (let x = 0; x < this.mapW; x++) {
          const flatIdx = x + y * this.mapW + z * this.mapW * this.mapH;
          this.setTerrain(x, y, z, terrain[flatIdx]);
          this.setFog(x, y, z, fog[flatIdx]);
        }
      }
    }
    // Clear dirty flags since this is a full load
    this.dirtyTerrain.clear();
    this.dirtyFog.clear();
  }

  // -----------------------------------------------------------------------
  // Export to monolithic arrays (for backward-compatible snapshot)
  // -----------------------------------------------------------------------

  toMonolithicTerrain(): Uint8Array {
    const vol = this.mapW * this.mapH * this.mapD;
    const arr = new Uint8Array(vol);
    for (let z = 0; z < this.mapD; z++) {
      for (let y = 0; y < this.mapH; y++) {
        for (let x = 0; x < this.mapW; x++) {
          arr[x + y * this.mapW + z * this.mapW * this.mapH] = this.getTerrain(x, y, z);
        }
      }
    }
    return arr;
  }

  toMonolithicFog(): Uint8Array {
    const vol = this.mapW * this.mapH * this.mapD;
    const arr = new Uint8Array(vol);
    for (let z = 0; z < this.mapD; z++) {
      for (let y = 0; y < this.mapH; y++) {
        for (let x = 0; x < this.mapW; x++) {
          arr[x + y * this.mapW + z * this.mapW * this.mapH] = this.getFog(x, y, z);
        }
      }
    }
    return arr;
  }

  // -----------------------------------------------------------------------
  // Encode/decode chunks (base64)
  // -----------------------------------------------------------------------

  encodeChunkedSnapshot(): ChunkedSnapshot {
    const terrainChunks: EncodedChunk[] = [];
    const fogChunks: EncodedChunk[] = [];

    for (let cz = 0; cz < this.chunksZ; cz++) {
      for (let cy = 0; cy < this.chunksY; cy++) {
        for (let cx = 0; cx < this.chunksX; cx++) {
          const key = chunkKeyStr(cx, cy, cz);

          const tChunk = this.terrainChunks.get(key);
          if (tChunk && !isAllZero(tChunk)) {
            terrainChunks.push({ cx, cy, cz, b64: encodeU8ToBase64(tChunk) });
          }

          const fChunk = this.fogChunks.get(key);
          if (fChunk && !isAllZero(fChunk)) {
            fogChunks.push({ cx, cy, cz, b64: encodeU8ToBase64(fChunk) });
          }
        }
      }
    }

    return {
      chunkMeta: { ...this.chunkMeta },
      terrainChunks,
      fogChunks,
      chunksX: this.chunksX,
      chunksY: this.chunksY,
      chunksZ: this.chunksZ,
    };
  }

  loadFromChunkedSnapshot(snap: ChunkedSnapshot): void {
    // Clear all chunks
    for (const [key, chunk] of this.terrainChunks) {
      chunk.fill(0);
    }
    for (const [key, chunk] of this.fogChunks) {
      chunk.fill(0);
    }

    // Load terrain chunks
    for (const ec of snap.terrainChunks) {
      const key = chunkKeyStr(ec.cx, ec.cy, ec.cz);
      const chunk = this.terrainChunks.get(key);
      if (chunk) {
        const decoded = decodeBase64ToU8(ec.b64);
        chunk.set(decoded.subarray(0, chunk.length));
      }
    }

    // Load fog chunks
    for (const ec of snap.fogChunks) {
      const key = chunkKeyStr(ec.cx, ec.cy, ec.cz);
      const chunk = this.fogChunks.get(key);
      if (chunk) {
        const decoded = decodeBase64ToU8(ec.b64);
        chunk.set(decoded.subarray(0, chunk.length));
      }
    }

    this.dirtyTerrain.clear();
    this.dirtyFog.clear();
  }

  // -----------------------------------------------------------------------
  // Dirty chunk tracking
  // -----------------------------------------------------------------------

  getDirtyTerrainChunks(): string[] {
    return [...this.dirtyTerrain];
  }

  getDirtyFogChunks(): string[] {
    return [...this.dirtyFog];
  }

  clearDirty(): void {
    this.dirtyTerrain.clear();
    this.dirtyFog.clear();
  }

  // -----------------------------------------------------------------------
  // Reset
  // -----------------------------------------------------------------------

  reset(): void {
    for (const chunk of this.terrainChunks.values()) chunk.fill(0);
    for (const chunk of this.fogChunks.values()) chunk.fill(0);
    this.dirtyTerrain.clear();
    this.dirtyFog.clear();
  }
}

// ---------------------------------------------------------------------------
// Utility
// ---------------------------------------------------------------------------

function isAllZero(arr: Uint8Array): boolean {
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] !== 0) return false;
  }
  return true;
}
