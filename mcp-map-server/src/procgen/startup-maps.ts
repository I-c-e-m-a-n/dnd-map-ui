/**
 * Startup Map Pack — 20 immutable map definitions with fixed seeds and specs.
 *
 * These maps are deterministic: same seed + spec always produces identical terrain.
 * Golden JSON files are generated to assets/startup-maps/ and verified via hashes.
 */

import type { MapSpec } from "@dnd-map/shared";

export interface StartupMapDef {
  /** Unique identifier (used as filename). */
  id: string;
  /** Human-readable display name. */
  name: string;
  /** Map specification including fixed seed. */
  spec: MapSpec;
}

export const STARTUP_MAP_PACK_VERSION = "v2";

export const STARTUP_MAPS: StartupMapDef[] = [
  // 01 Beach
  {
    id: "01-crescent-cove",
    name: "Crescent Cove",
    spec: { w: 120, h: 120, d: 8, seed: 10101, biome: "beach", topology: "flat", water: "coast", clutter: "medium", encounterStyle: "mixed", notes: "" },
  },
  // 02 Beach
  {
    id: "02-tide-pools",
    name: "Tide Pools",
    spec: { w: 100, h: 140, d: 6, seed: 10102, biome: "beach", topology: "flat", water: "coast", clutter: "high", encounterStyle: "open", notes: "" },
  },
  // 03 Cave
  {
    id: "03-glowshroom-hollows",
    name: "Glowshroom Hollows",
    spec: { w: 120, h: 120, d: 8, seed: 20101, biome: "cave", topology: "flat", water: "lake", clutter: "high", encounterStyle: "mixed", notes: "" },
  },
  // 04 Cave
  {
    id: "04-basalt-tunnels",
    name: "Basalt Tunnels",
    spec: { w: 140, h: 100, d: 8, seed: 20102, biome: "cave", topology: "flat", water: "none", clutter: "medium", encounterStyle: "chokepoints", notes: "" },
  },
  // 05 Village
  {
    id: "05-crossroads-market",
    name: "Crossroads Market",
    spec: { w: 140, h: 140, d: 6, seed: 30101, biome: "village", topology: "flat", water: "none", clutter: "medium", encounterStyle: "open", notes: "plaza" },
  },
  // 06 Village
  {
    id: "06-riverside-hamlet",
    name: "Riverside Hamlet",
    spec: { w: 160, h: 120, d: 6, seed: 30102, biome: "village", topology: "flat", water: "river", clutter: "medium", encounterStyle: "mixed", notes: "bridge" },
  },
  // 07 Mountain
  {
    id: "07-knife-pass",
    name: "Knife Pass",
    spec: { w: 180, h: 120, d: 12, seed: 40101, biome: "mountain_pass", topology: "cliffy", water: "none", clutter: "low", encounterStyle: "chokepoints", notes: "" },
  },
  // 08 Mountain
  {
    id: "08-snowline-switchback",
    name: "Snowline Switchback",
    spec: { w: 160, h: 160, d: 12, seed: 40102, biome: "mountain_pass", topology: "rolling", water: "river", clutter: "medium", encounterStyle: "mixed", notes: "bridge" },
  },
  // 09 Ruins
  {
    id: "09-sunken-atrium",
    name: "Sunken Atrium",
    spec: { w: 120, h: 120, d: 8, seed: 50101, biome: "ruins", topology: "flat", water: "lake", clutter: "medium", encounterStyle: "chokepoints", notes: "altar" },
  },
  // 10 Ruins
  {
    id: "10-shattered-colonnade",
    name: "Shattered Colonnade",
    spec: { w: 140, h: 140, d: 8, seed: 50102, biome: "ruins", topology: "flat", water: "none", clutter: "high", encounterStyle: "chokepoints", notes: "" },
  },
  // 11 Ship
  {
    id: "11-storm-deck",
    name: "Storm Deck",
    spec: { w: 120, h: 80, d: 6, seed: 60101, biome: "ship", topology: "flat", water: "coast", clutter: "low", encounterStyle: "open", notes: "" },
  },
  // 12 Ship
  {
    id: "12-galleon-hold",
    name: "Galleon Hold",
    spec: { w: 120, h: 100, d: 8, seed: 60102, biome: "ship", topology: "flat", water: "coast", clutter: "low", encounterStyle: "mixed", notes: "" },
  },
  // 13 Forest
  {
    id: "13-hunting-glade",
    name: "Hunting Glade",
    spec: { w: 160, h: 160, d: 8, seed: 70101, biome: "forest", topology: "rolling", water: "river", clutter: "high", encounterStyle: "mixed", notes: "" },
  },
  // 14 Swamp
  {
    id: "14-blackwater-mire",
    name: "Blackwater Mire",
    spec: { w: 160, h: 160, d: 8, seed: 80101, biome: "swamp", topology: "flat", water: "lake", clutter: "high", encounterStyle: "mixed", notes: "" },
  },
  // 15 Desert
  {
    id: "15-dune-ridge",
    name: "Dune Ridge",
    spec: { w: 160, h: 160, d: 6, seed: 90101, biome: "desert", topology: "rolling", water: "lake", clutter: "low", encounterStyle: "open", notes: "" },
  },
  // 16 Arctic
  {
    id: "16-ice-shelf",
    name: "Ice Shelf",
    spec: { w: 160, h: 160, d: 8, seed: 100101, biome: "arctic", topology: "flat", water: "lake", clutter: "low", encounterStyle: "open", notes: "" },
  },
  // 17 Volcano
  {
    id: "17-ash-basin",
    name: "Ash Basin",
    spec: { w: 140, h: 140, d: 10, seed: 110101, biome: "volcano", topology: "rolling", water: "none", clutter: "low", encounterStyle: "mixed", notes: "" },
  },
  // 18 City
  {
    id: "18-alley-grid",
    name: "Alley Grid",
    spec: { w: 180, h: 180, d: 6, seed: 120101, biome: "city_streets", topology: "flat", water: "none", clutter: "medium", encounterStyle: "mixed", notes: "plaza" },
  },
  // 19 Coast + Cave hybrid
  {
    id: "19-smugglers-mouth",
    name: "Smuggler's Mouth",
    spec: { w: 160, h: 140, d: 10, seed: 130101, biome: "coast_cave", topology: "cliffy", water: "coast", clutter: "medium", encounterStyle: "mixed", notes: "cave_entrance" },
  },
  // 20 Mixed Arena
  {
    id: "20-chokepoint-ring",
    name: "Chokepoint Ring",
    spec: { w: 200, h: 200, d: 6, seed: 140101, biome: "mixed_arena", topology: "flat", water: "none", clutter: "low", encounterStyle: "chokepoints", notes: "" },
  },
];
