/**
 * Voxel Chunk Codec — palette+bitpack, RLE, column-segment encodings.
 * ===================================================================
 *
 * Three encoding modes, chosen per-chunk by heuristic:
 *
 *   1. **Palette + Bitpack** ("pal")
 *      Build a local palette of distinct values. Store each voxel as a
 *      palette index packed into a Uint32 word array. Bits-per-entry =
 *      ceil(log2(paletteSize)), minimum 1. Single-value chunks = 0 bpe
 *      (palette alone encodes it).
 *
 *   2. **RLE** ("rle")
 *      Scan voxels in x-fast (row-major) order. Emit (value, runLength)
 *      pairs as varint-encoded bytes. Best when large contiguous runs
 *      dominate (e.g., mostly-empty chunks, flat terrain slabs).
 *
 *   3. **Column Segments** ("seg")
 *      For each (x, y) column, store vertical segments: [zStart, zEnd, value].
 *      Best for heightfield-like data with vertical extrusion (cliffs, walls,
 *      terrain stacks). Falls back to RLE if columns are fragmented.
 *
 * After encoding, an optional fast compressor (deflate via pako if available,
 * or raw bytes otherwise) reduces payload further. The encoded format is:
 *
 *   Header byte: [encodingId:4 | flags:4]
 *     encodingId: 0=raw, 1=pal, 2=rle, 3=seg
 *     flags: bit0 = compressed
 *
 *   Then encoding-specific bytes, optionally deflated.
 *
 * All functions are pure, deterministic, and operate on Uint8Array chunks.
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Encoding IDs stored in header nibble. */
export const ENC_RAW = 0;
export const ENC_PAL = 1;
export const ENC_RLE = 2;
export const ENC_SEG = 3;

/** Flag bits in header byte. */
const FLAG_COMPRESSED = 0x01;

// ---------------------------------------------------------------------------
// Varint helpers (unsigned LEB128)
// ---------------------------------------------------------------------------

export function encodeVarint(value: number, out: number[]): void {
  if (value < 0) value = 0;
  do {
    let byte = value & 0x7f;
    value >>>= 7;
    if (value > 0) byte |= 0x80;
    out.push(byte);
  } while (value > 0);
}

export function decodeVarint(buf: Uint8Array, offset: number): { value: number; bytesRead: number } {
  let value = 0;
  let shift = 0;
  let bytesRead = 0;
  let byte: number;
  do {
    if (offset + bytesRead >= buf.length) break;
    byte = buf[offset + bytesRead];
    value |= (byte & 0x7f) << shift;
    shift += 7;
    bytesRead++;
  } while (byte & 0x80);
  return { value: value >>> 0, bytesRead };
}

// ---------------------------------------------------------------------------
// Palette + Bitpack Encoder/Decoder
// ---------------------------------------------------------------------------

export interface PalettedResult {
  palette: number[];
  bitsPerEntry: number;
  /** Packed words. Empty if bitsPerEntry === 0 (single-value chunk). */
  packedWords: Uint32Array;
}

/**
 * Build palette and bitpack a chunk's voxel data.
 * @param data Flat voxel array (chunk volume).
 * @returns PalettedResult with palette, bpe, and packed words.
 */
export function palettize(data: Uint8Array): PalettedResult {
  // Build palette
  const seen = new Map<number, number>();
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (!seen.has(v)) seen.set(v, seen.size);
  }

  const palette: number[] = new Array(seen.size);
  for (const [val, idx] of seen) palette[idx] = val;

  if (palette.length <= 1) {
    // Single-value chunk: no packed data needed
    return { palette, bitsPerEntry: 0, packedWords: new Uint32Array(0) };
  }

  const bpe = Math.max(1, Math.ceil(Math.log2(palette.length)));
  const entriesPerWord = Math.floor(32 / bpe);
  const wordCount = Math.ceil(data.length / entriesPerWord);
  const packed = new Uint32Array(wordCount);

  for (let i = 0; i < data.length; i++) {
    const palIdx = seen.get(data[i])!;
    const wordIdx = Math.floor(i / entriesPerWord);
    const bitOffset = (i % entriesPerWord) * bpe;
    packed[wordIdx] |= (palIdx & ((1 << bpe) - 1)) << bitOffset;
  }

  return { palette, bitsPerEntry: bpe, packedWords: packed };
}

/**
 * Unpack paletted data back into a flat Uint8Array.
 */
export function unpalettize(pal: PalettedResult, length: number): Uint8Array {
  const out = new Uint8Array(length);

  if (pal.bitsPerEntry === 0) {
    // Single-value chunk
    if (pal.palette.length > 0) out.fill(pal.palette[0]);
    return out;
  }

  const bpe = pal.bitsPerEntry;
  const mask = (1 << bpe) - 1;
  const entriesPerWord = Math.floor(32 / bpe);

  for (let i = 0; i < length; i++) {
    const wordIdx = Math.floor(i / entriesPerWord);
    const bitOffset = (i % entriesPerWord) * bpe;
    const palIdx = (pal.packedWords[wordIdx] >>> bitOffset) & mask;
    out[i] = pal.palette[palIdx] ?? 0;
  }

  return out;
}

// ---------------------------------------------------------------------------
// RLE Encoder/Decoder
// ---------------------------------------------------------------------------

/**
 * RLE-encode a flat voxel array. Emits (value, runLength) pairs as varints.
 * Scan order: x-fast (index 0, 1, 2, ...).
 */
export function rleEncode(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < data.length) {
    const val = data[i];
    let run = 1;
    while (i + run < data.length && data[i + run] === val) run++;
    encodeVarint(val, out);
    encodeVarint(run, out);
    i += run;
  }
  return new Uint8Array(out);
}

/**
 * RLE-decode back into a flat Uint8Array.
 */
export function rleDecode(encoded: Uint8Array, length: number): Uint8Array {
  const out = new Uint8Array(length);
  let offset = 0;
  let writeIdx = 0;
  while (offset < encoded.length && writeIdx < length) {
    const v = decodeVarint(encoded, offset);
    offset += v.bytesRead;
    const r = decodeVarint(encoded, offset);
    offset += r.bytesRead;
    const end = Math.min(writeIdx + r.value, length);
    out.fill(v.value, writeIdx, end);
    writeIdx = end;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Column Segment Encoder/Decoder
// ---------------------------------------------------------------------------

export interface ColumnSegment {
  zStart: number;
  zEnd: number;   // exclusive
  value: number;
}

/**
 * Segment-encode a chunk by columns. For each (x, y), emit vertical run
 * segments [zStart, zEnd, value]. Only non-zero segments are stored.
 *
 * @param data   Flat voxel array indexed as x + y*cw + z*cw*ch
 * @param cw     Chunk width
 * @param ch     Chunk height
 * @param cd     Chunk depth (z-axis)
 * @returns Varint-encoded bytes.
 *
 * Format: for each column (x iterates fastest):
 *   numSegments (varint)
 *   for each segment: zStart (varint), zEnd (varint), value (varint)
 */
export function segEncode(data: Uint8Array, cw: number, ch: number, cd: number): Uint8Array {
  const out: number[] = [];
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const segments: ColumnSegment[] = [];
      let z = 0;
      while (z < cd) {
        const baseIdx = x + y * cw + z * cw * ch;
        const val = data[baseIdx];
        if (val === 0) { z++; continue; }
        const zStart = z;
        while (z < cd && data[x + y * cw + z * cw * ch] === val) z++;
        segments.push({ zStart, zEnd: z, value: val });
      }
      encodeVarint(segments.length, out);
      for (const seg of segments) {
        encodeVarint(seg.zStart, out);
        encodeVarint(seg.zEnd, out);
        encodeVarint(seg.value, out);
      }
    }
  }
  return new Uint8Array(out);
}

/**
 * Segment-decode back into a flat Uint8Array.
 */
export function segDecode(encoded: Uint8Array, cw: number, ch: number, cd: number): Uint8Array {
  const out = new Uint8Array(cw * ch * cd);
  let offset = 0;
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const n = decodeVarint(encoded, offset);
      offset += n.bytesRead;
      for (let s = 0; s < n.value; s++) {
        const zs = decodeVarint(encoded, offset); offset += zs.bytesRead;
        const ze = decodeVarint(encoded, offset); offset += ze.bytesRead;
        const v = decodeVarint(encoded, offset); offset += v.bytesRead;
        for (let z = zs.value; z < ze.value && z < cd; z++) {
          out[x + y * cw + z * cw * ch] = v.value;
        }
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Encoding selection heuristic
// ---------------------------------------------------------------------------

export interface ChunkStats {
  paletteSize: number;
  totalVoxels: number;
  nonZeroCount: number;
  /** Average run length in x-fast scan order. */
  avgRunLength: number;
  /** Fraction of columns that are single-segment or empty. */
  columnSimplicity: number;
}

/**
 * Analyze a chunk to determine optimal encoding.
 */
export function analyzeChunk(data: Uint8Array, cw: number, ch: number, cd: number): ChunkStats {
  const seen = new Set<number>();
  let nonZero = 0;
  for (let i = 0; i < data.length; i++) {
    seen.add(data[i]);
    if (data[i] !== 0) nonZero++;
  }

  // Average run length
  let runs = 0;
  let i = 0;
  while (i < data.length) {
    const val = data[i];
    while (i < data.length && data[i] === val) i++;
    runs++;
  }
  const avgRunLength = data.length / Math.max(1, runs);

  // Column simplicity: fraction of columns with 0 or 1 segment
  let simpleColumns = 0;
  const totalColumns = cw * ch;
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      let segCount = 0;
      let z = 0;
      while (z < cd) {
        const val = data[x + y * cw + z * cw * ch];
        if (val === 0) { z++; continue; }
        segCount++;
        while (z < cd && data[x + y * cw + z * cw * ch] === val) z++;
      }
      if (segCount <= 1) simpleColumns++;
    }
  }

  return {
    paletteSize: seen.size,
    totalVoxels: data.length,
    nonZeroCount: nonZero,
    avgRunLength,
    columnSimplicity: simpleColumns / Math.max(1, totalColumns),
  };
}

/**
 * Choose the best encoding for a chunk based on heuristics.
 * Returns encoding ID: ENC_PAL, ENC_RLE, or ENC_SEG.
 */
export function chooseBestEncoding(stats: ChunkStats, cd: number): number {
  // All-zero or single-value: palette is optimal (just 1-byte palette + 0 packed words)
  if (stats.paletteSize <= 1) return ENC_PAL;

  // Tall chunks with simple columns: segment encoding wins
  if (cd >= 8 && stats.columnSimplicity > 0.7) return ENC_SEG;

  // Long runs: RLE wins
  if (stats.avgRunLength > 8) return ENC_RLE;

  // Low palette count: bitpacking is very efficient
  if (stats.paletteSize <= 16) return ENC_PAL;

  // Default: RLE is generally good
  return ENC_RLE;
}

// ---------------------------------------------------------------------------
// Unified Encode / Decode
// ---------------------------------------------------------------------------

export interface EncodedChunkData {
  /** Encoding ID from header. */
  encoding: number;
  /** Raw encoded bytes (without header). For inspection/debugging. */
  rawBytes: Uint8Array;
  /** Full wire bytes including header. */
  wireBytes: Uint8Array;
  /** Human-readable encoding name. */
  encodingName: string;
}

const ENCODING_NAMES: Record<number, string> = {
  [ENC_RAW]: "raw",
  [ENC_PAL]: "pal",
  [ENC_RLE]: "rle",
  [ENC_SEG]: "seg",
};

/**
 * Encode a chunk using the best heuristic encoding.
 *
 * @param data  Flat voxel Uint8Array of size cw*ch*cd
 * @param cw    Chunk width
 * @param ch    Chunk height
 * @param cd    Chunk depth
 * @param forceEncoding  Override heuristic with a specific encoding ID
 * @returns EncodedChunkData with wire-ready bytes.
 */
export function encodeChunk(
  data: Uint8Array,
  cw: number,
  ch: number,
  cd: number,
  forceEncoding?: number,
): EncodedChunkData {
  const stats = analyzeChunk(data, cw, ch, cd);
  const enc = forceEncoding ?? chooseBestEncoding(stats, cd);
  let rawBytes: Uint8Array;

  switch (enc) {
    case ENC_PAL: {
      const pal = palettize(data);
      rawBytes = serializePaletted(pal);
      break;
    }
    case ENC_RLE: {
      rawBytes = rleEncode(data);
      break;
    }
    case ENC_SEG: {
      rawBytes = segEncode(data, cw, ch, cd);
      break;
    }
    default: {
      // Raw: just copy the data
      rawBytes = new Uint8Array(data);
      break;
    }
  }

  // Build wire bytes: [header, ...rawBytes]
  const header = (enc & 0x0f) << 4; // no compression flag for now
  const wireBytes = new Uint8Array(1 + rawBytes.length);
  wireBytes[0] = header;
  wireBytes.set(rawBytes, 1);

  return {
    encoding: enc,
    rawBytes,
    wireBytes,
    encodingName: ENCODING_NAMES[enc] ?? "unknown",
  };
}

/**
 * Decode a chunk from wire bytes.
 *
 * @param wireBytes  Encoded bytes (header + payload)
 * @param cw    Chunk width
 * @param ch    Chunk height
 * @param cd    Chunk depth
 * @returns Flat Uint8Array of size cw*ch*cd.
 */
export function decodeChunk(
  wireBytes: Uint8Array,
  cw: number,
  ch: number,
  cd: number,
): Uint8Array {
  if (wireBytes.length === 0) {
    return new Uint8Array(cw * ch * cd);
  }

  const header = wireBytes[0];
  const enc = (header >>> 4) & 0x0f;
  const _compressed = (header & FLAG_COMPRESSED) !== 0;
  let payload = wireBytes.subarray(1);

  // Future: if compressed, decompress payload here

  const vol = cw * ch * cd;

  switch (enc) {
    case ENC_PAL: {
      const pal = deserializePaletted(payload);
      return unpalettize(pal, vol);
    }
    case ENC_RLE: {
      return rleDecode(payload, vol);
    }
    case ENC_SEG: {
      return segDecode(payload, cw, ch, cd);
    }
    default: {
      // Raw
      const out = new Uint8Array(vol);
      out.set(payload.subarray(0, vol));
      return out;
    }
  }
}

// ---------------------------------------------------------------------------
// Paletted serialization helpers
// ---------------------------------------------------------------------------

/**
 * Serialize a PalettedResult to bytes.
 * Format:
 *   paletteSize (varint)
 *   palette entries (1 byte each — terrain indices are 0-255)
 *   bitsPerEntry (1 byte)
 *   packedWords (4 bytes each, little-endian)
 */
function serializePaletted(pal: PalettedResult): Uint8Array {
  const header: number[] = [];
  encodeVarint(pal.palette.length, header);
  for (const v of pal.palette) header.push(v & 0xff);
  header.push(pal.bitsPerEntry & 0xff);

  const wordBytes = pal.packedWords.length * 4;
  const out = new Uint8Array(header.length + wordBytes);
  out.set(header);

  // Write packed words as little-endian uint32
  const dv = new DataView(out.buffer, out.byteOffset + header.length, wordBytes);
  for (let i = 0; i < pal.packedWords.length; i++) {
    dv.setUint32(i * 4, pal.packedWords[i], true);
  }

  return out;
}

/**
 * Deserialize a PalettedResult from bytes.
 */
function deserializePaletted(buf: Uint8Array): PalettedResult {
  let offset = 0;
  const ps = decodeVarint(buf, offset);
  offset += ps.bytesRead;
  const paletteSize = ps.value;

  const palette: number[] = [];
  for (let i = 0; i < paletteSize; i++) {
    palette.push(buf[offset++]);
  }

  const bitsPerEntry = buf[offset++];

  if (bitsPerEntry === 0) {
    return { palette, bitsPerEntry: 0, packedWords: new Uint32Array(0) };
  }

  const remaining = buf.length - offset;
  const wordCount = Math.floor(remaining / 4);
  const packedWords = new Uint32Array(wordCount);
  const dv = new DataView(buf.buffer, buf.byteOffset + offset, wordCount * 4);
  for (let i = 0; i < wordCount; i++) {
    packedWords[i] = dv.getUint32(i * 4, true);
  }

  return { palette, bitsPerEntry, packedWords };
}

// ---------------------------------------------------------------------------
// Utility: check if a chunk is all-zero (implicit default)
// ---------------------------------------------------------------------------

export function isAllDefault(data: Uint8Array, defaultValue: number = 0): boolean {
  for (let i = 0; i < data.length; i++) {
    if (data[i] !== defaultValue) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Base64 encode/decode for Uint8Array (for JSON save files only)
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
// Stable hashing for chunk content (for dedup and caching)
// ---------------------------------------------------------------------------

/**
 * FNV-1a 32-bit hash of a Uint8Array. Fast, deterministic, good distribution.
 * NOT cryptographic — used for content-addressing and dedup.
 */
export function fnv1a32(data: Uint8Array): number {
  let hash = 0x811c9dc5; // FNV offset basis
  for (let i = 0; i < data.length; i++) {
    hash ^= data[i];
    hash = Math.imul(hash, 0x01000193); // FNV prime
  }
  return hash >>> 0; // unsigned
}

/**
 * Hex string of FNV-1a hash.
 */
export function chunkContentHash(data: Uint8Array): string {
  return fnv1a32(data).toString(16).padStart(8, "0");
}
