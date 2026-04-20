/**
 * verify-startup-maps — Verify golden startup map files against current procgen output.
 *
 * Compares terrain/fog hashes from regeneration against assets/startup-maps/hashes.json.
 * Exits with code 1 on any drift.
 *
 * Usage: tsx scripts/verify-startup-maps.ts
 */

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { STARTUP_MAPS } from "../mcp-map-server/src/procgen/startup-maps.js";
import { generateMap } from "../mcp-map-server/src/procgen/index.js";

const assetsDir = path.resolve(import.meta.dirname ?? ".", "../assets/startup-maps");
const hashesPath = path.join(assetsDir, "hashes.json");

if (!fs.existsSync(hashesPath)) {
  console.error(`ERROR: ${hashesPath} not found. Run 'pnpm gen:startup-maps' first.`);
  process.exit(1);
}

const hashesFile = JSON.parse(fs.readFileSync(hashesPath, "utf-8"));
const goldenHashes: Record<string, { terrainHash: string; fogHash: string }> = hashesFile.maps;

let failures = 0;

console.log(`Verifying ${STARTUP_MAPS.length} startup maps against golden hashes...`);

for (const def of STARTUP_MAPS) {
  const golden = goldenHashes[def.id];
  if (!golden) {
    console.error(`  FAIL: ${def.id} — no golden hash entry`);
    failures++;
    continue;
  }

  const result = generateMap(def.spec);
  const terrainHash = createHash("sha256").update(result.terrainB64).digest("hex").slice(0, 16);
  const fogHash = createHash("sha256").update(result.fogB64).digest("hex").slice(0, 16);

  if (terrainHash !== golden.terrainHash) {
    console.error(`  FAIL: ${def.id} — terrain hash drift: expected ${golden.terrainHash}, got ${terrainHash}`);
    failures++;
  } else if (fogHash !== golden.fogHash) {
    console.error(`  FAIL: ${def.id} — fog hash drift: expected ${golden.fogHash}, got ${fogHash}`);
    failures++;
  } else {
    console.log(`  OK: ${def.id}`);
  }
}

if (failures > 0) {
  console.error(`\nVERIFICATION FAILED: ${failures} map(s) drifted. Regenerate with 'pnpm gen:startup-maps'.`);
  process.exit(1);
} else {
  console.log(`\nAll ${STARTUP_MAPS.length} maps verified OK.`);
}
