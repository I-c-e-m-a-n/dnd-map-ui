/**
 * Voxel subsystem — chunked storage, codec, and compression.
 */

export {
  // Codec: encoding/decoding
  ENC_RAW,
  ENC_PAL,
  ENC_RLE,
  ENC_SEG,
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
  type PalettedResult,
  type ColumnSegment,
  type ChunkStats,
  type EncodedChunkData,
} from "./codec.js";

export {
  // Chunk map
  SparseChunkMap,
  DEFAULT_CHUNK_DIMS,
  DENSE_VOLUME_LIMIT,
  HARD_VOLUME_CAP,
  type ChunkDims,
  // Note: ChunkCoord is NOT re-exported here to avoid collision with
  // the Zod-based ChunkCoord already exported from mcp/materials.ts.
} from "./chunk.js";
