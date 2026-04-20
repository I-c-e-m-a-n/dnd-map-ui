/**
 * gen-startup-maps — Generate golden JSON files, top-down PNG previews,
 * and hashes.json for the 20-map startup pack.
 *
 * Output directory: assets/startup-maps/
 *
 * Usage: tsx scripts/gen-startup-maps.ts
 */

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";
import { STARTUP_MAPS, STARTUP_MAP_PACK_VERSION } from "../mcp-map-server/src/procgen/startup-maps.js";
import { generateMap } from "../mcp-map-server/src/procgen/index.js";

// ---------------------------------------------------------------------------
// Terrain color palette (matches UI TERRAIN_COLORS)
// ---------------------------------------------------------------------------

const TERRAIN_RGB: [number, number, number][] = [
  [26, 26, 46],     // 0: void/dark bg
  [58, 95, 58],     // 1: grass
  [139, 115, 85],   // 2: dirt
  [70, 130, 180],   // 3: water
  [128, 128, 128],  // 4: stone
  [244, 224, 176],  // 5: sand
  [47, 79, 47],     // 6: forest
  [139, 0, 0],      // 7: lava
  [232, 232, 232],  // 8: ice
  [101, 67, 33],    // 9: wood
  [75, 0, 130],     // 10: arcane
  [46, 46, 46],     // 11: dark
  [218, 165, 32],   // 12: gold
  [176, 196, 222],  // 13: marble
  [85, 107, 47],    // 14: swamp
  [255, 99, 71],    // 15: fire
];

// ---------------------------------------------------------------------------
// Minimal PNG encoder (uncompressed RGBA)
// ---------------------------------------------------------------------------

function encodePNG(width: number, height: number, rgba: Uint8Array): Buffer {
  // Build raw scanlines: each row is [filterByte=0] + RGBA pixels
  const rawLen = height * (1 + width * 4);
  const raw = Buffer.alloc(rawLen);
  let offset = 0;
  for (let y = 0; y < height; y++) {
    raw[offset++] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const si = (y * width + x) * 4;
      raw[offset++] = rgba[si];
      raw[offset++] = rgba[si + 1];
      raw[offset++] = rgba[si + 2];
      raw[offset++] = rgba[si + 3];
    }
  }

  const compressed = zlib.deflateSync(raw, { level: 6 });

  // PNG file structure
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  function chunk(type: string, data: Buffer): Buffer {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const typeB = Buffer.from(type, "ascii");
    const body = Buffer.concat([typeB, data]);
    const crc = crc32(body);
    const crcB = Buffer.alloc(4);
    crcB.writeUInt32BE(crc >>> 0);
    return Buffer.concat([len, body, crcB]);
  }

  // IHDR
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const idat = chunk("IDAT", compressed);
  const iend = chunk("IEND", Buffer.alloc(0));

  return Buffer.concat([sig, chunk("IHDR", ihdr), idat, iend]);
}

// CRC32 for PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c;
}
function crc32(buf: Buffer): number {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

// ---------------------------------------------------------------------------
// Render top-down preview of z=0
// ---------------------------------------------------------------------------

function renderPreview(terrain: Uint8Array, w: number, h: number, maxPx: number = 256): Buffer {
  // Scale down if needed
  const scale = Math.max(1, Math.ceil(Math.max(w, h) / maxPx));
  const pw = Math.ceil(w / scale);
  const ph = Math.ceil(h / scale);
  const rgba = new Uint8Array(pw * ph * 4);

  for (let py = 0; py < ph; py++) {
    for (let px = 0; px < pw; px++) {
      const sx = px * scale;
      const sy = py * scale;
      const ti = terrain[sx + sy * w]; // z=0 slice
      const rgb = ti < TERRAIN_RGB.length ? TERRAIN_RGB[ti] : TERRAIN_RGB[0];
      const idx = (py * pw + px) * 4;
      rgba[idx] = rgb[0];
      rgba[idx + 1] = rgb[1];
      rgba[idx + 2] = rgb[2];
      rgba[idx + 3] = 255;
    }
  }

  return encodePNG(pw, ph, rgba);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const outDir = path.resolve(import.meta.dirname ?? ".", "../assets/startup-maps");
fs.mkdirSync(outDir, { recursive: true });

console.log(`Generating ${STARTUP_MAPS.length} startup maps (pack ${STARTUP_MAP_PACK_VERSION})...`);

const hashes: Record<string, { terrainHash: string; fogHash: string; pngHash: string }> = {};

for (const def of STARTUP_MAPS) {
  const t0 = Date.now();
  const result = generateMap(def.spec);
  const elapsed = Date.now() - t0;

  // Write JSON
  const jsonPayload = {
    id: def.id,
    name: def.name,
    version: STARTUP_MAP_PACK_VERSION,
    spec: def.spec,
    terrainB64: result.terrainB64,
    fogB64: result.fogB64,
    meta: result.meta,
    seed: result.seed,
    retries: result.retries,
    valid: result.valid,
    validation: result.validation,
  };
  const jsonPath = path.join(outDir, `${def.id}.json`);
  fs.writeFileSync(jsonPath, JSON.stringify(jsonPayload, null, 2));

  // Write PNG preview
  const pngBuf = renderPreview(result.terrain, result.meta.w, result.meta.h);
  const pngPath = path.join(outDir, `${def.id}.png`);
  fs.writeFileSync(pngPath, pngBuf);

  // Compute hashes
  const terrainHash = createHash("sha256").update(result.terrainB64).digest("hex").slice(0, 16);
  const fogHash = createHash("sha256").update(result.fogB64).digest("hex").slice(0, 16);
  const pngHash = createHash("sha256").update(pngBuf).digest("hex").slice(0, 16);
  hashes[def.id] = { terrainHash, fogHash, pngHash };

  const validStr = result.valid ? "VALID" : `INVALID (r=${result.validation.reachabilityRatio.toFixed(2)})`;
  console.log(
    `  ${def.id.padEnd(28)} ${def.spec.w}x${def.spec.h}x${def.spec.d} ` +
    `seed=${String(def.spec.seed).padEnd(7)} ${validStr} ` +
    `retries=${result.retries} ${elapsed}ms`
  );
}

// Write hashes.json
const hashesPath = path.join(outDir, "hashes.json");
fs.writeFileSync(hashesPath, JSON.stringify({
  version: STARTUP_MAP_PACK_VERSION,
  generated: new Date().toISOString(),
  maps: hashes,
}, null, 2));

console.log(`\nDone. ${STARTUP_MAPS.length} maps + PNGs + hashes.json written to ${outDir}`);
