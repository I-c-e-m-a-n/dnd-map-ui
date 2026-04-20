# Map Storage Formats

## Overview

The map system supports two storage formats for terrain and fog data, selected automatically based on map volume:

| Format | When Used | Fields |
|--------|-----------|--------|
| **Dense (legacy)** | volume <= 640K cells (200x200x16) | `terrainB64`, `fogB64` |
| **Chunked** | volume > 640K cells | `chunkMeta`, `terrainChunks[]`, `fogChunks[]` |

Both formats coexist in the same snapshot envelope. `loadFromSnapshot()` accepts either.

## Dense Legacy Format

Terrain and fog stored as flat `Uint8Array(w*h*d)`, base64-encoded for JSON serialization.

```
Index: x + y*w + z*w*h   (z-slices contiguous)
```

**Pros**: Simple, fast for small maps, zero overhead.  
**Cons**: O(w*h*d) memory regardless of content. Unusable for 500x500x500.

## Chunked Format

### Chunk Grid

Map volume is divided into fixed-size chunks (default 32x32x32 = 32KB each).

```
chunksX = ceil(w / cw)
chunksY = ceil(h / ch)
chunksZ = ceil(d / cd)
```

Only chunks containing non-default voxels are stored. Empty/default chunks are implicit (never allocated, never serialized).

### Snapshot Fields

```typescript
interface GameSnapshot {
  // ... common fields ...

  // Dense (small maps only)
  terrainB64: string;   // empty string when chunked
  fogB64: string;       // empty string when chunked

  // Chunked (large maps only)
  chunkMeta?: { cw: number; ch: number; cd: number };
  terrainChunks?: EncodedChunkEntry[];
  fogChunks?: EncodedChunkEntry[];
}

interface EncodedChunkEntry {
  cx: number;  // chunk X coordinate
  cy: number;  // chunk Y coordinate  
  cz: number;  // chunk Z coordinate
  enc: string; // encoding name: "pal", "rle", "seg", "raw"
  b64: string; // base64-encoded wire bytes (header + payload)
}
```

### Wire Byte Format

Each encoded chunk is a byte array with a 1-byte header followed by encoding-specific payload:

```
[header: 1 byte] [payload: N bytes]

Header byte layout:
  bits 7-4: encoding ID (0=raw, 1=pal, 2=rle, 3=seg)
  bits 3-0: flags (bit 0 = compressed, reserved for future use)
```

For JSON save files, the wire bytes are base64-encoded into the `b64` field.

## Encoding Modes

### 1. Palette + Bitpack (`pal`, ID=1)

Best for chunks with few distinct terrain values (typical: 1-8 types per chunk).

```
Serialized format:
  paletteSize    (varint)
  palette[0..N]  (1 byte each, terrain index 0-255)
  bitsPerEntry   (1 byte)
  packedWords[]  (uint32 little-endian)
```

**Single-value optimization**: If paletteSize=1, bitsPerEntry=0 and no packed words are stored. The entire chunk is reconstructed from the single palette entry. A 32x32x32 all-zero chunk compresses to ~4 bytes.

Bits per entry is `ceil(log2(paletteSize))`. Entries are packed into 32-bit words, with `floor(32/bpe)` entries per word.

### 2. Run-Length Encoding (`rle`, ID=2)

Best for chunks with long contiguous runs of the same value.

```
Serialized format:
  Sequence of (value, runLength) pairs, both varint-encoded.
  Scan order: x-fast (index 0, 1, 2, ...)
```

A 32x32x32 chunk filled with a single value: 2-4 bytes.  
A chunk with 1000-cell runs: ~65 pairs = ~130 bytes.

### 3. Column Segments (`seg`, ID=3)

Best for heightfield-like data with vertical extrusion (cliffs, walls, terrain stacks).

```
Serialized format:
  For each column (y iterates, then x within y):
    numSegments  (varint)
    For each segment:
      zStart     (varint)
      zEnd       (varint, exclusive)
      value      (varint)
```

Zero-value (default) segments are omitted. An empty column has numSegments=0.

### 4. Raw (`raw`, ID=0)

Fallback: uncompressed copy of the chunk data. Used when no encoding provides benefit.

## Encoding Selection Heuristic

Per-chunk analysis determines the optimal encoding:

1. **Single value** (paletteSize <= 1) → `pal` (trivial: just the palette)
2. **Tall chunks with simple columns** (cd >= 8, columnSimplicity > 0.7) → `seg`
3. **Long runs** (avgRunLength > 8) → `rle`
4. **Low palette** (paletteSize <= 16) → `pal`
5. **Default** → `rle`

The heuristic runs in O(chunkVolume) time and is deterministic.

## SparseChunkMap

Internal data structure backing chunked storage:

- **Lazy allocation**: Chunks are only allocated on first non-default write
- **Implicit defaults**: Unallocated chunks return the default value (0 for terrain, configurable)
- **Dirty tracking**: Per-chunk dirty flags for efficient delta snapshots
- **Content hashing**: FNV-1a per-chunk hash for dedup and caching
- **Bi-directional conversion**: `toMonolithic()` / `loadFromMonolithic()` for backward compat

### Memory Comparison

| Map Size | Dense (3 arrays) | Sparse (10% filled) | Savings |
|----------|-------------------|----------------------|---------|
| 100x100x4 | 120 KB | 120 KB (below threshold) | 0% |
| 200x200x16 | 1.9 MB | 1.9 MB (at threshold) | 0% |
| 200x200x17 | 2.0 MB | ~200 KB (sparse) | 90% |
| 500x500x64 | 48 MB | ~4.8 MB (sparse) | 90% |
| 500x500x500 | 375 MB | ~3.7 MB (sparse) | 99% |

## Backward Compatibility

- Old dense saves (terrainB64/fogB64) load correctly in the new system
- Small maps continue to use dense format (no behavior change)
- The chunked format is additive: new optional fields on the snapshot envelope
- `DENSE_VOLUME_LIMIT` (640K cells) is the switchover threshold

## Runtime vs Save-File Encoding

| Context | Format |
|---------|--------|
| JSON save files | Base64-encoded wire bytes in `b64` field |
| WebSocket live streaming | Binary frames (planned: raw wire bytes, no base64) |
| In-memory runtime | Monolithic `Uint8Array` (small maps) or `SparseChunkMap` (large maps) |

## Constants

```typescript
DENSE_VOLUME_LIMIT = 200 * 200 * 16  // 640K cells
HARD_VOLUME_CAP = 500 * 500 * 500    // 125M cells
DEFAULT_CHUNK_DIMS = { cw: 32, ch: 32, cd: 32 }
```
