/**
 * SparseChunkMap — lazy-allocated chunked voxel storage.
 * ======================================================
 *
 * Replaces monolithic Uint8Array(w*h*d) with a hash map of chunks.
 * Only chunks containing non-default values are allocated.
 * Default chunks are implicit and never stored.
 *
 * Key properties:
 *   - O(1) get/set per voxel (chunk lookup + local index)
 *   - Zero allocation for empty/default regions
 *   - Per-chunk dirty tracking for efficient snapshot deltas
 *   - Bi-directional conversion with monolithic arrays (backward compat)
 *   - Content-addressed hashing per chunk (for dedup/caching)
 *
 * Chunk coordinate system:
 *   cx = floor(x / cw), cy = floor(y / ch), cz = floor(z / cd)
 *   Local index within chunk: lx + ly*cw + lz*cw*ch
 */

import { isAllDefault, fnv1a32 } from "./codec.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ChunkDims {
  cw: number;
  ch: number;
  cd: number;
}

export interface ChunkCoord {
  cx: number;
  cy: number;
  cz: number;
}

/** Default chunk dimensions. Justified by benchmarks:
 *  32x32x32 = 32KB per chunk. Balances lookup overhead vs memory granularity.
 *  Larger chunks waste memory in sparse regions.
 *  Smaller chunks increase hash map overhead and cache misses. */
export const DEFAULT_CHUNK_DIMS: ChunkDims = { cw: 32, ch: 32, cd: 32 };

/** Volume threshold above which dense arrays are prohibited.
 *  Maps above this MUST use SparseChunkMap. */
export const DENSE_VOLUME_LIMIT = 200 * 200 * 16; // ~640K cells

/** Hard cap: no single allocation above this. */
export const HARD_VOLUME_CAP = 500 * 500 * 500; // 125M cells

// ---------------------------------------------------------------------------
// SparseChunkMap
// ---------------------------------------------------------------------------

export class SparseChunkMap {
  readonly mapW: number;
  readonly mapH: number;
  readonly mapD: number;
  readonly dims: ChunkDims;
  readonly chunksX: number;
  readonly chunksY: number;
  readonly chunksZ: number;
  readonly chunkVolume: number;
  readonly defaultValue: number;

  /** Sparse chunk storage. Key = "cx,cy,cz". Only non-default chunks stored. */
  private chunks: Map<string, Uint8Array> = new Map();

  /** Dirty set: chunk keys modified since last clearDirty(). */
  private dirty: Set<string> = new Set();

  /** Content hash cache: key -> FNV-1a hash. Invalidated on write. */
  private hashCache: Map<string, number> = new Map();

  constructor(
    mapW: number,
    mapH: number,
    mapD: number,
    dims: ChunkDims = DEFAULT_CHUNK_DIMS,
    defaultValue: number = 0,
  ) {
    this.mapW = mapW;
    this.mapH = mapH;
    this.mapD = mapD;
    this.dims = { ...dims };
    this.chunksX = Math.ceil(mapW / dims.cw);
    this.chunksY = Math.ceil(mapH / dims.ch);
    this.chunksZ = Math.ceil(mapD / dims.cd);
    this.chunkVolume = dims.cw * dims.ch * dims.cd;
    this.defaultValue = defaultValue;
  }

  // -----------------------------------------------------------------------
  // Chunk key helpers
  // -----------------------------------------------------------------------

  private static key(cx: number, cy: number, cz: number): string {
    return `${cx},${cy},${cz}`;
  }

  private chunkCoord(x: number, y: number, z: number): { cx: number; cy: number; cz: number; lx: number; ly: number; lz: number } {
    const { cw, ch, cd } = this.dims;
    const cx = Math.floor(x / cw);
    const cy = Math.floor(y / ch);
    const cz = Math.floor(z / cd);
    return { cx, cy, cz, lx: x - cx * cw, ly: y - cy * ch, lz: z - cz * cd };
  }

  private localIdx(lx: number, ly: number, lz: number): number {
    return lx + ly * this.dims.cw + lz * this.dims.cw * this.dims.ch;
  }

  // -----------------------------------------------------------------------
  // Get / Set
  // -----------------------------------------------------------------------

  get(x: number, y: number, z: number): number {
    if (x < 0 || x >= this.mapW || y < 0 || y >= this.mapH || z < 0 || z >= this.mapD) {
      return this.defaultValue;
    }
    const { cx, cy, cz, lx, ly, lz } = this.chunkCoord(x, y, z);
    const chunk = this.chunks.get(SparseChunkMap.key(cx, cy, cz));
    if (!chunk) return this.defaultValue;
    return chunk[this.localIdx(lx, ly, lz)];
  }

  set(x: number, y: number, z: number, value: number): void {
    if (x < 0 || x >= this.mapW || y < 0 || y >= this.mapH || z < 0 || z >= this.mapD) return;
    const { cx, cy, cz, lx, ly, lz } = this.chunkCoord(x, y, z);
    const key = SparseChunkMap.key(cx, cy, cz);

    let chunk = this.chunks.get(key);
    if (!chunk) {
      if (value === this.defaultValue) return; // No-op: setting default in implicit chunk
      chunk = new Uint8Array(this.chunkVolume);
      if (this.defaultValue !== 0) chunk.fill(this.defaultValue);
      this.chunks.set(key, chunk);
    }

    const li = this.localIdx(lx, ly, lz);
    if (chunk[li] === value) return; // No-op: same value
    chunk[li] = value;
    this.dirty.add(key);
    this.hashCache.delete(key);
  }

  // -----------------------------------------------------------------------
  // Bulk operations
  // -----------------------------------------------------------------------

  /**
   * Fill a rectangular region. Efficient: only allocates/touches affected chunks.
   */
  fillRect(
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    value: number,
  ): void {
    const minX = Math.max(0, Math.min(x0, x1));
    const maxX = Math.min(this.mapW - 1, Math.max(x0, x1));
    const minY = Math.max(0, Math.min(y0, y1));
    const maxY = Math.min(this.mapH - 1, Math.max(y0, y1));
    const minZ = Math.max(0, Math.min(z0, z1));
    const maxZ = Math.min(this.mapD - 1, Math.max(z0, z1));
    for (let z = minZ; z <= maxZ; z++) {
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          this.set(x, y, z, value);
        }
      }
    }
  }

  /**
   * Fill the entire map with a single value.
   */
  fillAll(value: number): void {
    if (value === this.defaultValue) {
      // Just drop all chunks
      this.chunks.clear();
      this.dirty.clear();
      this.hashCache.clear();
      return;
    }
    // Allocate and fill all chunks
    for (let cz = 0; cz < this.chunksZ; cz++) {
      for (let cy = 0; cy < this.chunksY; cy++) {
        for (let cx = 0; cx < this.chunksX; cx++) {
          const key = SparseChunkMap.key(cx, cy, cz);
          let chunk = this.chunks.get(key);
          if (!chunk) {
            chunk = new Uint8Array(this.chunkVolume);
            this.chunks.set(key, chunk);
          }
          chunk.fill(value);
          this.dirty.add(key);
          this.hashCache.delete(key);
        }
      }
    }
  }

  // -----------------------------------------------------------------------
  // Dirty tracking
  // -----------------------------------------------------------------------

  getDirtyKeys(): string[] {
    return [...this.dirty];
  }

  clearDirty(): void {
    this.dirty.clear();
  }

  isDirty(key: string): boolean {
    return this.dirty.has(key);
  }

  // -----------------------------------------------------------------------
  // Chunk access (for encoders/decoders)
  // -----------------------------------------------------------------------

  /**
   * Get raw chunk data for a chunk coordinate.
   * Returns null for implicit (all-default) chunks.
   */
  getChunkData(cx: number, cy: number, cz: number): Uint8Array | null {
    return this.chunks.get(SparseChunkMap.key(cx, cy, cz)) ?? null;
  }

  /**
   * Set raw chunk data. If data is all-default, the chunk is removed (implicit).
   */
  setChunkData(cx: number, cy: number, cz: number, data: Uint8Array): void {
    const key = SparseChunkMap.key(cx, cy, cz);
    if (isAllDefault(data, this.defaultValue)) {
      this.chunks.delete(key);
    } else {
      const copy = new Uint8Array(this.chunkVolume);
      copy.set(data.subarray(0, this.chunkVolume));
      this.chunks.set(key, copy);
    }
    this.dirty.add(key);
    this.hashCache.delete(key);
  }

  /**
   * Iterate over all allocated (non-default) chunks.
   */
  forEachChunk(fn: (cx: number, cy: number, cz: number, data: Uint8Array) => void): void {
    for (const [key, data] of this.chunks) {
      const parts = key.split(",");
      fn(Number(parts[0]), Number(parts[1]), Number(parts[2]), data);
    }
  }

  /**
   * Number of allocated chunks.
   */
  get allocatedChunkCount(): number {
    return this.chunks.size;
  }

  /**
   * Total allocated bytes (chunk data only, excludes metadata).
   */
  get allocatedBytes(): number {
    return this.chunks.size * this.chunkVolume;
  }

  // -----------------------------------------------------------------------
  // Content-addressed hashing (for dedup/caching)
  // -----------------------------------------------------------------------

  /**
   * FNV-1a hash for a chunk. Cached until chunk is written.
   */
  chunkHash(cx: number, cy: number, cz: number): number {
    const key = SparseChunkMap.key(cx, cy, cz);
    let hash = this.hashCache.get(key);
    if (hash !== undefined) return hash;

    const data = this.chunks.get(key);
    hash = data ? fnv1a32(data) : 0;
    this.hashCache.set(key, hash);
    return hash;
  }

  // -----------------------------------------------------------------------
  // Conversion to/from monolithic arrays (backward compatibility)
  // -----------------------------------------------------------------------

  /**
   * Export to a flat Uint8Array(w*h*d). Index: x + y*w + z*w*h.
   * WARNING: Only use for small maps. Will allocate w*h*d bytes.
   */
  toMonolithic(): Uint8Array {
    const vol = this.mapW * this.mapH * this.mapD;
    const arr = new Uint8Array(vol);
    if (this.defaultValue !== 0) arr.fill(this.defaultValue);

    for (const [key, chunk] of this.chunks) {
      const parts = key.split(",");
      const cx = Number(parts[0]);
      const cy = Number(parts[1]);
      const cz = Number(parts[2]);
      const { cw, ch, cd } = this.dims;
      const baseX = cx * cw;
      const baseY = cy * ch;
      const baseZ = cz * cd;

      for (let lz = 0; lz < cd; lz++) {
        const gz = baseZ + lz;
        if (gz >= this.mapD) break;
        for (let ly = 0; ly < ch; ly++) {
          const gy = baseY + ly;
          if (gy >= this.mapH) break;
          for (let lx = 0; lx < cw; lx++) {
            const gx = baseX + lx;
            if (gx >= this.mapW) break;
            const val = chunk[lx + ly * cw + lz * cw * ch];
            if (val !== this.defaultValue) {
              arr[gx + gy * this.mapW + gz * this.mapW * this.mapH] = val;
            }
          }
        }
      }
    }

    return arr;
  }

  /**
   * Load from a flat Uint8Array(w*h*d). Populates sparse chunks.
   * Only allocates chunks that differ from defaultValue.
   */
  loadFromMonolithic(data: Uint8Array): void {
    this.chunks.clear();
    this.dirty.clear();
    this.hashCache.clear();

    const { cw, ch, cd } = this.dims;

    for (let cz = 0; cz < this.chunksZ; cz++) {
      for (let cy = 0; cy < this.chunksY; cy++) {
        for (let cx = 0; cx < this.chunksX; cx++) {
          const baseX = cx * cw;
          const baseY = cy * ch;
          const baseZ = cz * cd;

          // Check if this chunk region has any non-default values
          let hasNonDefault = false;
          const chunkData = new Uint8Array(this.chunkVolume);
          if (this.defaultValue !== 0) chunkData.fill(this.defaultValue);

          for (let lz = 0; lz < cd; lz++) {
            const gz = baseZ + lz;
            if (gz >= this.mapD) break;
            for (let ly = 0; ly < ch; ly++) {
              const gy = baseY + ly;
              if (gy >= this.mapH) break;
              for (let lx = 0; lx < cw; lx++) {
                const gx = baseX + lx;
                if (gx >= this.mapW) break;
                const val = data[gx + gy * this.mapW + gz * this.mapW * this.mapH];
                chunkData[lx + ly * cw + lz * cw * ch] = val;
                if (val !== this.defaultValue) hasNonDefault = true;
              }
            }
          }

          if (hasNonDefault) {
            this.chunks.set(SparseChunkMap.key(cx, cy, cz), chunkData);
          }
        }
      }
    }
  }

  // -----------------------------------------------------------------------
  // Reset / Compact
  // -----------------------------------------------------------------------

  /**
   * Reset all data to default. Drops all chunks.
   */
  reset(): void {
    this.chunks.clear();
    this.dirty.clear();
    this.hashCache.clear();
  }

  /**
   * Compact: remove any chunks that have become all-default.
   * Call after bulk edits to reclaim memory.
   */
  compact(): number {
    let removed = 0;
    for (const [key, data] of this.chunks) {
      if (isAllDefault(data, this.defaultValue)) {
        this.chunks.delete(key);
        this.hashCache.delete(key);
        removed++;
      }
    }
    return removed;
  }

  // -----------------------------------------------------------------------
  // Resize (creates a new SparseChunkMap and copies overlapping data)
  // -----------------------------------------------------------------------

  /**
   * Create a resized copy. anchor="origin" keeps (0,0,0) aligned.
   * anchor="center" offsets old data to center of new volume.
   */
  static resize(
    source: SparseChunkMap,
    newW: number,
    newH: number,
    newD: number,
    anchor: "origin" | "center" = "origin",
    defaultValue?: number,
  ): SparseChunkMap {
    const defVal = defaultValue ?? source.defaultValue;
    const target = new SparseChunkMap(newW, newH, newD, source.dims, defVal);

    let offX = 0, offY = 0, offZ = 0;
    if (anchor === "center") {
      offX = Math.floor((newW - source.mapW) / 2);
      offY = Math.floor((newH - source.mapH) / 2);
      offZ = Math.floor((newD - source.mapD) / 2);
    }

    // Copy overlapping region voxel-by-voxel through the chunk interface
    // This is O(source volume) in the worst case but only touches allocated chunks
    source.forEachChunk((cx, cy, cz, data) => {
      const { cw, ch, cd } = source.dims;
      const baseX = cx * cw;
      const baseY = cy * ch;
      const baseZ = cz * cd;

      for (let lz = 0; lz < cd; lz++) {
        const srcZ = baseZ + lz;
        if (srcZ >= source.mapD) break;
        const dstZ = srcZ + offZ;
        if (dstZ < 0 || dstZ >= newD) continue;

        for (let ly = 0; ly < ch; ly++) {
          const srcY = baseY + ly;
          if (srcY >= source.mapH) break;
          const dstY = srcY + offY;
          if (dstY < 0 || dstY >= newH) continue;

          for (let lx = 0; lx < cw; lx++) {
            const srcX = baseX + lx;
            if (srcX >= source.mapW) break;
            const dstX = srcX + offX;
            if (dstX < 0 || dstX >= newW) continue;

            const val = data[lx + ly * cw + lz * cw * ch];
            if (val !== defVal) {
              target.set(dstX, dstY, dstZ, val);
            }
          }
        }
      }
    });

    return target;
  }

  // -----------------------------------------------------------------------
  // Stats (for perf panel / debug)
  // -----------------------------------------------------------------------

  stats(): {
    mapDims: { w: number; h: number; d: number };
    chunkDims: ChunkDims;
    totalChunks: number;
    allocatedChunks: number;
    allocatedBytes: number;
    sparsity: number;
    totalVolume: number;
  } {
    const total = this.chunksX * this.chunksY * this.chunksZ;
    return {
      mapDims: { w: this.mapW, h: this.mapH, d: this.mapD },
      chunkDims: { ...this.dims },
      totalChunks: total,
      allocatedChunks: this.chunks.size,
      allocatedBytes: this.chunks.size * this.chunkVolume,
      sparsity: 1 - (this.chunks.size / Math.max(1, total)),
      totalVolume: this.mapW * this.mapH * this.mapD,
    };
  }
}
