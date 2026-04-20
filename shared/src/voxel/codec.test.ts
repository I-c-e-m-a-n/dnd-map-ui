/**
 * Voxel codec + SparseChunkMap tests.
 *
 * Coverage:
 *   - Varint encode/decode round-trip
 *   - Palette+bitpack: round-trip, single-value, multi-value, 256-palette
 *   - RLE: round-trip, all-zero, single-run, many-runs
 *   - Column segments: round-trip, empty columns, tall stacks
 *   - Unified encode/decode with heuristic selection
 *   - Determinism: same input -> same output bytes
 *   - Base64 round-trip
 *   - FNV-1a hash determinism and collision avoidance
 *   - SparseChunkMap: get/set, lazy allocation, dirty tracking,
 *     monolithic conversion, resize, compact, stats
 */

import { describe, it, expect } from "vitest";
import {
  encodeVarint,
  decodeVarint,
  palettize,
  unpalettize,
  rleEncode,
  rleDecode,
  segEncode,
  segDecode,
  analyzeChunk,
  chooseBestEncoding,
  encodeChunk,
  decodeChunk,
  isAllDefault,
  encodeU8ToBase64,
  decodeBase64ToU8,
  fnv1a32,
  chunkContentHash,
  ENC_PAL,
  ENC_RLE,
  ENC_SEG,
  ENC_RAW,
} from "./codec.js";
import { SparseChunkMap, DEFAULT_CHUNK_DIMS } from "./chunk.js";

// ---------------------------------------------------------------------------
// Varint
// ---------------------------------------------------------------------------

describe("Varint", () => {
  it("encodes and decodes small values", () => {
    for (const v of [0, 1, 127]) {
      const out: number[] = [];
      encodeVarint(v, out);
      expect(out.length).toBe(1);
      const { value, bytesRead } = decodeVarint(new Uint8Array(out), 0);
      expect(value).toBe(v);
      expect(bytesRead).toBe(1);
    }
  });

  it("encodes and decodes multi-byte values", () => {
    for (const v of [128, 255, 1000, 65535, 1_000_000, 0xFFFFFFFF >>> 0]) {
      const out: number[] = [];
      encodeVarint(v, out);
      expect(out.length).toBeGreaterThan(1);
      const { value } = decodeVarint(new Uint8Array(out), 0);
      expect(value).toBe(v >>> 0);
    }
  });

  it("decodes at arbitrary offsets", () => {
    const buf: number[] = [0xAA]; // prefix byte
    encodeVarint(300, buf);
    const { value, bytesRead } = decodeVarint(new Uint8Array(buf), 1);
    expect(value).toBe(300);
    expect(bytesRead).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Palette + Bitpack
// ---------------------------------------------------------------------------

describe("Palette+Bitpack", () => {
  it("round-trips a single-value chunk", () => {
    const data = new Uint8Array(32 * 32 * 32).fill(5);
    const pal = palettize(data);
    expect(pal.palette).toEqual([5]);
    expect(pal.bitsPerEntry).toBe(0);
    expect(pal.packedWords.length).toBe(0);
    const decoded = unpalettize(pal, data.length);
    expect(decoded).toEqual(data);
  });

  it("round-trips a two-value chunk", () => {
    const data = new Uint8Array(64);
    for (let i = 0; i < 64; i++) data[i] = i % 2 === 0 ? 3 : 7;
    const pal = palettize(data);
    expect(pal.palette.length).toBe(2);
    expect(pal.bitsPerEntry).toBe(1);
    const decoded = unpalettize(pal, data.length);
    expect(decoded).toEqual(data);
  });

  it("round-trips a chunk with 16 distinct values", () => {
    const data = new Uint8Array(256);
    for (let i = 0; i < 256; i++) data[i] = i % 16;
    const pal = palettize(data);
    expect(pal.palette.length).toBe(16);
    expect(pal.bitsPerEntry).toBe(4);
    const decoded = unpalettize(pal, data.length);
    expect(decoded).toEqual(data);
  });

  it("round-trips a chunk with all 256 values", () => {
    const data = new Uint8Array(512);
    for (let i = 0; i < 512; i++) data[i] = i % 256;
    const pal = palettize(data);
    expect(pal.palette.length).toBe(256);
    expect(pal.bitsPerEntry).toBe(8);
    const decoded = unpalettize(pal, data.length);
    expect(decoded).toEqual(data);
  });

  it("handles empty data", () => {
    const data = new Uint8Array(0);
    const pal = palettize(data);
    expect(pal.palette.length).toBe(0);
    const decoded = unpalettize(pal, 0);
    expect(decoded.length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// RLE
// ---------------------------------------------------------------------------

describe("RLE", () => {
  it("round-trips all-zero data", () => {
    const data = new Uint8Array(1024);
    const encoded = rleEncode(data);
    // Should be very small: one run of 1024 zeros
    expect(encoded.length).toBeLessThan(10);
    const decoded = rleDecode(encoded, data.length);
    expect(decoded).toEqual(data);
  });

  it("round-trips alternating values", () => {
    const data = new Uint8Array(100);
    for (let i = 0; i < 100; i++) data[i] = i % 2;
    const encoded = rleEncode(data);
    const decoded = rleDecode(encoded, data.length);
    expect(decoded).toEqual(data);
  });

  it("round-trips random-ish data", () => {
    const data = new Uint8Array(500);
    let seed = 42;
    for (let i = 0; i < 500; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      data[i] = seed % 10;
    }
    const encoded = rleEncode(data);
    const decoded = rleDecode(encoded, data.length);
    expect(decoded).toEqual(data);
  });

  it("single-element data", () => {
    const data = new Uint8Array([42]);
    const encoded = rleEncode(data);
    const decoded = rleDecode(encoded, 1);
    expect(decoded).toEqual(data);
  });

  it("compresses long runs efficiently", () => {
    const data = new Uint8Array(10000).fill(7);
    const encoded = rleEncode(data);
    expect(encoded.length).toBeLessThan(10);
  });
});

// ---------------------------------------------------------------------------
// Column Segments
// ---------------------------------------------------------------------------

describe("Column Segments", () => {
  const CW = 4, CH = 4, CD = 8;

  it("round-trips all-zero data", () => {
    const data = new Uint8Array(CW * CH * CD);
    const encoded = segEncode(data, CW, CH, CD);
    const decoded = segDecode(encoded, CW, CH, CD);
    expect(decoded).toEqual(data);
  });

  it("round-trips a single vertical column", () => {
    const data = new Uint8Array(CW * CH * CD);
    // Fill column at (1, 2) with value 5 from z=2 to z=5
    for (let z = 2; z < 6; z++) {
      data[1 + 2 * CW + z * CW * CH] = 5;
    }
    const encoded = segEncode(data, CW, CH, CD);
    const decoded = segDecode(encoded, CW, CH, CD);
    expect(decoded).toEqual(data);
  });

  it("round-trips multiple segments per column", () => {
    const data = new Uint8Array(CW * CH * CD);
    // Column (0,0): z=0..1 = 3, z=4..6 = 7
    data[0 + 0 * CW + 0 * CW * CH] = 3;
    data[0 + 0 * CW + 1 * CW * CH] = 3;
    data[0 + 0 * CW + 4 * CW * CH] = 7;
    data[0 + 0 * CW + 5 * CW * CH] = 7;
    data[0 + 0 * CW + 6 * CW * CH] = 7;
    const encoded = segEncode(data, CW, CH, CD);
    const decoded = segDecode(encoded, CW, CH, CD);
    expect(decoded).toEqual(data);
  });

  it("compresses tall uniform columns efficiently", () => {
    const cw = 8, ch = 8, cd = 64;
    const data = new Uint8Array(cw * ch * cd);
    // Fill all columns with value 1 from z=0 to z=63
    data.fill(1);
    const encoded = segEncode(data, cw, ch, cd);
    // Each column = 1 segment: should be very compact
    expect(encoded.length).toBeLessThan(data.length / 4);
    const decoded = segDecode(encoded, cw, ch, cd);
    expect(decoded).toEqual(data);
  });
});

// ---------------------------------------------------------------------------
// Chunk analysis + heuristic
// ---------------------------------------------------------------------------

describe("Chunk Analysis", () => {
  it("detects single-value chunks", () => {
    const data = new Uint8Array(32 * 32 * 32).fill(0);
    const stats = analyzeChunk(data, 32, 32, 32);
    expect(stats.paletteSize).toBe(1);
    expect(stats.avgRunLength).toBe(data.length);
    expect(chooseBestEncoding(stats, 32)).toBe(ENC_PAL);
  });

  it("prefers RLE for long runs with moderate palette", () => {
    const data = new Uint8Array(32 * 32 * 32);
    // Fill in stripes of 1000 cells each
    for (let i = 0; i < data.length; i++) {
      data[i] = Math.floor(i / 1000) % 20;
    }
    const stats = analyzeChunk(data, 32, 32, 32);
    expect(stats.avgRunLength).toBeGreaterThan(8);
    expect(chooseBestEncoding(stats, 32)).toBe(ENC_RLE);
  });

  it("prefers segments for tall simple columns", () => {
    const cw = 8, ch = 8, cd = 32;
    const data = new Uint8Array(cw * ch * cd);
    // Each column: single value from z=0..15
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const val = (x + y * cw) % 5 + 1;
        for (let z = 0; z < 16; z++) {
          data[x + y * cw + z * cw * ch] = val;
        }
      }
    }
    const stats = analyzeChunk(data, cw, ch, cd);
    expect(stats.columnSimplicity).toBeGreaterThan(0.7);
    expect(chooseBestEncoding(stats, cd)).toBe(ENC_SEG);
  });
});

// ---------------------------------------------------------------------------
// Unified encode/decode
// ---------------------------------------------------------------------------

describe("Unified encode/decode", () => {
  it("round-trips with auto-selected encoding (all-zero)", () => {
    const data = new Uint8Array(32 * 32 * 32);
    const encoded = encodeChunk(data, 32, 32, 32);
    expect(encoded.encoding).toBe(ENC_PAL);
    const decoded = decodeChunk(encoded.wireBytes, 32, 32, 32);
    expect(decoded).toEqual(data);
  });

  it("round-trips with auto-selected encoding (mixed data)", () => {
    const data = new Uint8Array(16 * 16 * 16);
    let seed = 123;
    for (let i = 0; i < data.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      data[i] = seed % 5;
    }
    const encoded = encodeChunk(data, 16, 16, 16);
    const decoded = decodeChunk(encoded.wireBytes, 16, 16, 16);
    expect(decoded).toEqual(data);
  });

  it("round-trips with forced PAL encoding", () => {
    const data = new Uint8Array(64);
    for (let i = 0; i < 64; i++) data[i] = i % 8;
    const encoded = encodeChunk(data, 4, 4, 4, ENC_PAL);
    expect(encoded.encoding).toBe(ENC_PAL);
    const decoded = decodeChunk(encoded.wireBytes, 4, 4, 4);
    expect(decoded).toEqual(data);
  });

  it("round-trips with forced RLE encoding", () => {
    const data = new Uint8Array(512).fill(3);
    data[100] = 7;
    const encoded = encodeChunk(data, 8, 8, 8, ENC_RLE);
    expect(encoded.encoding).toBe(ENC_RLE);
    const decoded = decodeChunk(encoded.wireBytes, 8, 8, 8);
    expect(decoded).toEqual(data);
  });

  it("round-trips with forced SEG encoding", () => {
    const cw = 4, ch = 4, cd = 8;
    const data = new Uint8Array(cw * ch * cd);
    for (let z = 0; z < 4; z++) data[1 + 1 * cw + z * cw * ch] = 9;
    const encoded = encodeChunk(data, cw, ch, cd, ENC_SEG);
    expect(encoded.encoding).toBe(ENC_SEG);
    const decoded = decodeChunk(encoded.wireBytes, cw, ch, cd);
    expect(decoded).toEqual(data);
  });

  it("round-trips with forced RAW encoding", () => {
    const data = new Uint8Array(64);
    for (let i = 0; i < 64; i++) data[i] = i;
    const encoded = encodeChunk(data, 4, 4, 4, ENC_RAW);
    expect(encoded.encoding).toBe(ENC_RAW);
    const decoded = decodeChunk(encoded.wireBytes, 4, 4, 4);
    expect(decoded).toEqual(data);
  });

  it("handles empty wireBytes gracefully", () => {
    const decoded = decodeChunk(new Uint8Array(0), 4, 4, 4);
    expect(decoded).toEqual(new Uint8Array(64));
  });
});

// ---------------------------------------------------------------------------
// Determinism
// ---------------------------------------------------------------------------

describe("Determinism", () => {
  it("same input produces identical wire bytes", () => {
    const data = new Uint8Array(256);
    let seed = 777;
    for (let i = 0; i < 256; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      data[i] = seed % 8;
    }
    const enc1 = encodeChunk(data, 8, 8, 4);
    const enc2 = encodeChunk(data, 8, 8, 4);
    expect(enc1.wireBytes).toEqual(enc2.wireBytes);
    expect(enc1.encoding).toBe(enc2.encoding);
  });
});

// ---------------------------------------------------------------------------
// Compression effectiveness
// ---------------------------------------------------------------------------

describe("Compression effectiveness", () => {
  it("all-zero 32x32x32 compresses to <20 bytes", () => {
    const data = new Uint8Array(32 * 32 * 32);
    const encoded = encodeChunk(data, 32, 32, 32);
    expect(encoded.wireBytes.length).toBeLessThan(20);
  });

  it("single-value 32x32x32 compresses to <20 bytes", () => {
    const data = new Uint8Array(32 * 32 * 32).fill(42);
    const encoded = encodeChunk(data, 32, 32, 32);
    expect(encoded.wireBytes.length).toBeLessThan(20);
  });

  it("two-value checkerboard is < 50% of raw", () => {
    const data = new Uint8Array(32 * 32 * 32);
    for (let i = 0; i < data.length; i++) data[i] = i % 2;
    const encoded = encodeChunk(data, 32, 32, 32);
    expect(encoded.wireBytes.length).toBeLessThan(data.length / 2);
  });

  it("heightfield with 4 terrain types compresses well with segments", () => {
    const cw = 32, ch = 32, cd = 32;
    const data = new Uint8Array(cw * ch * cd);
    // Create a heightfield: each column has terrain from z=0 to height
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const height = 4 + (x + y) % 8;
        const val = ((x * 3 + y * 7) % 4) + 1;
        for (let z = 0; z < height; z++) {
          data[x + y * cw + z * cw * ch] = val;
        }
      }
    }
    const encoded = encodeChunk(data, cw, ch, cd);
    // Should be much smaller than raw (32768 bytes)
    expect(encoded.wireBytes.length).toBeLessThan(data.length / 4);
  });
});

// ---------------------------------------------------------------------------
// isAllDefault
// ---------------------------------------------------------------------------

describe("isAllDefault", () => {
  it("returns true for all-zero", () => {
    expect(isAllDefault(new Uint8Array(100))).toBe(true);
  });

  it("returns false when one byte differs", () => {
    const data = new Uint8Array(100);
    data[50] = 1;
    expect(isAllDefault(data)).toBe(false);
  });

  it("checks against custom default", () => {
    const data = new Uint8Array(100).fill(5);
    expect(isAllDefault(data, 5)).toBe(true);
    expect(isAllDefault(data, 0)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Base64
// ---------------------------------------------------------------------------

describe("Base64", () => {
  it("round-trips binary data", () => {
    const data = new Uint8Array(256);
    for (let i = 0; i < 256; i++) data[i] = i;
    const b64 = encodeU8ToBase64(data);
    const decoded = decodeBase64ToU8(b64);
    expect(decoded).toEqual(data);
  });

  it("round-trips empty data", () => {
    const b64 = encodeU8ToBase64(new Uint8Array(0));
    const decoded = decodeBase64ToU8(b64);
    expect(decoded.length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// FNV-1a hash
// ---------------------------------------------------------------------------

describe("FNV-1a hash", () => {
  it("is deterministic", () => {
    const data = new Uint8Array([1, 2, 3, 4, 5]);
    expect(fnv1a32(data)).toBe(fnv1a32(data));
  });

  it("empty data returns offset basis", () => {
    expect(fnv1a32(new Uint8Array(0))).toBe(0x811c9dc5);
  });

  it("different data produces different hashes", () => {
    const a = new Uint8Array([1, 2, 3]);
    const b = new Uint8Array([1, 2, 4]);
    expect(fnv1a32(a)).not.toBe(fnv1a32(b));
  });

  it("chunkContentHash returns 8-char hex", () => {
    const hash = chunkContentHash(new Uint8Array([0, 1, 2]));
    expect(hash.length).toBe(8);
    expect(/^[0-9a-f]{8}$/.test(hash)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// SparseChunkMap
// ---------------------------------------------------------------------------

describe("SparseChunkMap", () => {
  const dims = { cw: 4, ch: 4, cd: 4 };

  describe("basic get/set", () => {
    it("returns default for unset cells", () => {
      const map = new SparseChunkMap(16, 16, 8, dims);
      expect(map.get(0, 0, 0)).toBe(0);
      expect(map.get(15, 15, 7)).toBe(0);
    });

    it("returns default for out-of-bounds", () => {
      const map = new SparseChunkMap(16, 16, 8, dims);
      expect(map.get(-1, 0, 0)).toBe(0);
      expect(map.get(16, 0, 0)).toBe(0);
    });

    it("sets and gets a value", () => {
      const map = new SparseChunkMap(16, 16, 8, dims);
      map.set(5, 5, 3, 42);
      expect(map.get(5, 5, 3)).toBe(42);
    });

    it("does not allocate chunk for default value", () => {
      const map = new SparseChunkMap(16, 16, 8, dims);
      map.set(5, 5, 3, 0);
      expect(map.allocatedChunkCount).toBe(0);
    });

    it("ignores out-of-bounds set", () => {
      const map = new SparseChunkMap(16, 16, 8, dims);
      map.set(-1, 0, 0, 5);
      expect(map.allocatedChunkCount).toBe(0);
    });
  });

  describe("lazy allocation", () => {
    it("allocates chunk only on non-default write", () => {
      const map = new SparseChunkMap(16, 16, 8, dims);
      expect(map.allocatedChunkCount).toBe(0);
      map.set(0, 0, 0, 1);
      expect(map.allocatedChunkCount).toBe(1);
      map.set(5, 5, 5, 2);
      expect(map.allocatedChunkCount).toBe(2); // different chunk
    });

    it("two cells in same chunk share one allocation", () => {
      const map = new SparseChunkMap(16, 16, 8, dims);
      map.set(0, 0, 0, 1);
      map.set(1, 1, 1, 2);
      expect(map.allocatedChunkCount).toBe(1); // both in chunk (0,0,0)
    });
  });

  describe("dirty tracking", () => {
    it("tracks dirty chunks", () => {
      const map = new SparseChunkMap(16, 16, 8, dims);
      map.set(0, 0, 0, 1);
      expect(map.getDirtyKeys().length).toBe(1);
    });

    it("clears dirty set", () => {
      const map = new SparseChunkMap(16, 16, 8, dims);
      map.set(0, 0, 0, 1);
      map.clearDirty();
      expect(map.getDirtyKeys().length).toBe(0);
    });

    it("does not mark dirty for no-op writes", () => {
      const map = new SparseChunkMap(16, 16, 8, dims);
      map.set(0, 0, 0, 1);
      map.clearDirty();
      map.set(0, 0, 0, 1); // same value
      expect(map.getDirtyKeys().length).toBe(0);
    });
  });

  describe("monolithic conversion", () => {
    it("round-trips through monolithic", () => {
      const map = new SparseChunkMap(8, 8, 4, dims);
      map.set(1, 2, 3, 7);
      map.set(7, 7, 3, 9);
      const mono = map.toMonolithic();
      expect(mono[1 + 2 * 8 + 3 * 8 * 8]).toBe(7);
      expect(mono[7 + 7 * 8 + 3 * 8 * 8]).toBe(9);

      const map2 = new SparseChunkMap(8, 8, 4, dims);
      map2.loadFromMonolithic(mono);
      expect(map2.get(1, 2, 3)).toBe(7);
      expect(map2.get(7, 7, 3)).toBe(9);
      expect(map2.get(0, 0, 0)).toBe(0);
    });

    it("does not allocate chunks for all-zero regions", () => {
      const mono = new Uint8Array(8 * 8 * 4); // all zero
      mono[0] = 5; // one non-zero cell in chunk (0,0,0)
      const map = new SparseChunkMap(8, 8, 4, dims);
      map.loadFromMonolithic(mono);
      expect(map.allocatedChunkCount).toBe(1);
      expect(map.get(0, 0, 0)).toBe(5);
    });
  });

  describe("compact", () => {
    it("removes chunks that became all-default", () => {
      const map = new SparseChunkMap(8, 8, 4, dims);
      map.set(0, 0, 0, 5);
      expect(map.allocatedChunkCount).toBe(1);
      map.set(0, 0, 0, 0); // set back to default
      const removed = map.compact();
      expect(removed).toBe(1);
      expect(map.allocatedChunkCount).toBe(0);
    });
  });

  describe("reset", () => {
    it("drops all chunks", () => {
      const map = new SparseChunkMap(16, 16, 8, dims);
      map.set(0, 0, 0, 1);
      map.set(5, 5, 5, 2);
      map.reset();
      expect(map.allocatedChunkCount).toBe(0);
      expect(map.get(0, 0, 0)).toBe(0);
    });
  });

  describe("fillAll", () => {
    it("filling with default drops all chunks", () => {
      const map = new SparseChunkMap(8, 8, 4, dims);
      map.set(0, 0, 0, 5);
      map.fillAll(0);
      expect(map.allocatedChunkCount).toBe(0);
    });

    it("filling with non-default allocates all chunks", () => {
      const map = new SparseChunkMap(8, 8, 4, dims);
      map.fillAll(3);
      expect(map.allocatedChunkCount).toBeGreaterThan(0);
      expect(map.get(4, 4, 2)).toBe(3);
    });
  });

  describe("resize", () => {
    it("preserves data in overlapping region (origin anchor)", () => {
      const map = new SparseChunkMap(8, 8, 4, dims);
      map.set(2, 2, 1, 99);
      const resized = SparseChunkMap.resize(map, 16, 16, 8);
      expect(resized.get(2, 2, 1)).toBe(99);
      expect(resized.get(0, 0, 0)).toBe(0);
      expect(resized.mapW).toBe(16);
    });

    it("crops data outside new bounds", () => {
      const map = new SparseChunkMap(8, 8, 4, dims);
      map.set(7, 7, 3, 42);
      const resized = SparseChunkMap.resize(map, 4, 4, 2);
      expect(resized.get(7, 7, 3)).toBe(0); // out of bounds
      expect(resized.mapW).toBe(4);
    });

    it("center anchor offsets data", () => {
      const map = new SparseChunkMap(4, 4, 4, dims);
      map.set(0, 0, 0, 11);
      const resized = SparseChunkMap.resize(map, 8, 8, 8, "center");
      // Offset should be (2,2,2)
      expect(resized.get(2, 2, 2)).toBe(11);
      expect(resized.get(0, 0, 0)).toBe(0);
    });
  });

  describe("chunk access", () => {
    it("getChunkData returns null for unallocated chunks", () => {
      const map = new SparseChunkMap(8, 8, 4, dims);
      expect(map.getChunkData(0, 0, 0)).toBe(null);
    });

    it("getChunkData returns data for allocated chunks", () => {
      const map = new SparseChunkMap(8, 8, 4, dims);
      map.set(0, 0, 0, 5);
      const data = map.getChunkData(0, 0, 0);
      expect(data).not.toBe(null);
      expect(data![0]).toBe(5);
    });

    it("setChunkData with all-default removes chunk", () => {
      const map = new SparseChunkMap(8, 8, 4, dims);
      map.set(0, 0, 0, 5);
      expect(map.allocatedChunkCount).toBe(1);
      map.setChunkData(0, 0, 0, new Uint8Array(dims.cw * dims.ch * dims.cd));
      expect(map.allocatedChunkCount).toBe(0);
    });

    it("forEachChunk iterates only allocated chunks", () => {
      const map = new SparseChunkMap(16, 16, 8, dims);
      map.set(0, 0, 0, 1);
      map.set(5, 5, 5, 2);
      let count = 0;
      map.forEachChunk(() => count++);
      expect(count).toBe(2);
    });
  });

  describe("content hashing", () => {
    it("same chunk content produces same hash", () => {
      const map = new SparseChunkMap(8, 8, 4, dims);
      map.set(0, 0, 0, 5);
      const h1 = map.chunkHash(0, 0, 0);
      const h2 = map.chunkHash(0, 0, 0);
      expect(h1).toBe(h2);
    });

    it("different data produces different hash", () => {
      const map = new SparseChunkMap(8, 8, 4, dims);
      map.set(0, 0, 0, 5);
      const h1 = map.chunkHash(0, 0, 0);
      map.set(0, 0, 0, 6);
      const h2 = map.chunkHash(0, 0, 0);
      expect(h1).not.toBe(h2);
    });

    it("unallocated chunk hash is 0", () => {
      const map = new SparseChunkMap(8, 8, 4, dims);
      expect(map.chunkHash(0, 0, 0)).toBe(0);
    });
  });

  describe("stats", () => {
    it("reports correct stats", () => {
      const map = new SparseChunkMap(16, 16, 8, dims);
      map.set(0, 0, 0, 1);
      const s = map.stats();
      expect(s.mapDims).toEqual({ w: 16, h: 16, d: 8 });
      expect(s.allocatedChunks).toBe(1);
      expect(s.totalVolume).toBe(16 * 16 * 8);
      expect(s.sparsity).toBeGreaterThan(0);
      expect(s.allocatedBytes).toBe(dims.cw * dims.ch * dims.cd);
    });
  });

  describe("custom default value", () => {
    it("uses custom default for fog (defaultValue=1)", () => {
      const map = new SparseChunkMap(8, 8, 4, dims, 1);
      expect(map.get(0, 0, 0)).toBe(1);
      map.set(0, 0, 0, 0); // reveal fog
      expect(map.get(0, 0, 0)).toBe(0);
      expect(map.allocatedChunkCount).toBe(1);
    });
  });
});

// ---------------------------------------------------------------------------
// Integration: SparseChunkMap + Codec
// ---------------------------------------------------------------------------

describe("SparseChunkMap + Codec integration", () => {
  it("encode all allocated chunks and decode back identically", () => {
    const dims = { cw: 8, ch: 8, cd: 8 };
    const map = new SparseChunkMap(16, 16, 8, dims);

    // Paint some terrain
    for (let x = 0; x < 10; x++) {
      for (let y = 0; y < 10; y++) {
        map.set(x, y, 0, ((x + y) % 5) + 1);
      }
    }
    // A cliff at z=1..3
    for (let x = 3; x < 6; x++) {
      for (let z = 1; z < 4; z++) {
        map.set(x, 5, z, 3);
      }
    }

    // Encode each allocated chunk
    const encoded: Array<{ cx: number; cy: number; cz: number; wire: Uint8Array }> = [];
    map.forEachChunk((cx, cy, cz, data) => {
      const result = encodeChunk(data, dims.cw, dims.ch, dims.cd);
      encoded.push({ cx, cy, cz, wire: result.wireBytes });
    });

    // Decode into a new map
    const map2 = new SparseChunkMap(16, 16, 8, dims);
    for (const { cx, cy, cz, wire } of encoded) {
      const decoded = decodeChunk(wire, dims.cw, dims.ch, dims.cd);
      map2.setChunkData(cx, cy, cz, decoded);
    }

    // Verify all cells match
    for (let z = 0; z < 8; z++) {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          expect(map2.get(x, y, z)).toBe(map.get(x, y, z));
        }
      }
    }
  });
});
