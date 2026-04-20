/**
 * Terrain Materials, Conditions, and Map Generation schemas.
 * =========================================================
 *
 * Terrain Materials Registry:
 *   - MaterialCategory: grouping for terrain types (Surface, Liquid, Hazard, etc.)
 *   - MaterialType: a specific terrain material (mud, lava, ice, etc.)
 *   - Condition: a notice-only tag (difficult, burning, acid, etc.)
 *   - TerrainIndexMeta: maps a terrain index (0-255) to a material + label + hex
 *
 * NOTICE server event:
 *   - Emitted when a token moves onto a tile with conditions
 *   - No mechanical effects — display only
 *
 * GENERATE_MAP intent:
 *   - Client sends MapSpec, server runs procgen and loads result
 *
 * Chunked terrain/fog for huge maps:
 *   - ChunkMeta, TerrainChunk, FogChunk schemas
 */

import { z } from "zod";

/** Inline Vec3 schema to avoid circular import with protocol.ts */
const Vec3Inline = z.object({ x: z.number(), y: z.number(), z: z.number() });

// ---------------------------------------------------------------------------
// Conditions — notice-only tags, no mechanical effects
// ---------------------------------------------------------------------------

export const ConditionSeverity = z.enum(["info", "warning", "danger"]);
export type ConditionSeverity = z.infer<typeof ConditionSeverity>;

export const ConditionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  severity: ConditionSeverity,
  /** Template for notice text. Use {token} and {condition} placeholders. */
  messageTemplate: z.string().default("{token} is subject to {condition}"),
});
export type Condition = z.infer<typeof ConditionSchema>;

/** Built-in conditions. Users can add more. */
export const DEFAULT_CONDITIONS: Condition[] = [
  { id: "difficult", label: "Difficult Terrain", severity: "info", messageTemplate: "{token} is subject to {condition}" },
  { id: "burning", label: "Burning", severity: "danger", messageTemplate: "{token} is subject to {condition}" },
  { id: "acid", label: "Acid", severity: "danger", messageTemplate: "{token} is subject to {condition}" },
  { id: "frozen", label: "Frozen", severity: "warning", messageTemplate: "{token} is subject to {condition}" },
  { id: "shocked", label: "Shocked", severity: "warning", messageTemplate: "{token} is subject to {condition}" },
  { id: "slippery", label: "Slippery", severity: "info", messageTemplate: "{token} is subject to {condition}" },
  { id: "obscured", label: "Obscured", severity: "info", messageTemplate: "{token} is subject to {condition}" },
  { id: "necrotic", label: "Necrotic", severity: "danger", messageTemplate: "{token} is subject to {condition}" },
  { id: "radiant", label: "Radiant", severity: "warning", messageTemplate: "{token} is subject to {condition}" },
];

// ---------------------------------------------------------------------------
// Material Categories
// ---------------------------------------------------------------------------

export const MaterialCategorySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  sortOrder: z.number().int().nonnegative().default(0),
});
export type MaterialCategory = z.infer<typeof MaterialCategorySchema>;

export const DEFAULT_MATERIAL_CATEGORIES: MaterialCategory[] = [
  { id: "surface", name: "Surface", sortOrder: 0 },
  { id: "liquid", name: "Liquid", sortOrder: 1 },
  { id: "vegetation", name: "Vegetation", sortOrder: 2 },
  { id: "structure", name: "Structure", sortOrder: 3 },
  { id: "hazard", name: "Hazard", sortOrder: 4 },
  { id: "magical", name: "Magical", sortOrder: 5 },
  { id: "urban", name: "Urban", sortOrder: 6 },
  { id: "planar", name: "Planar", sortOrder: 7 },
];

// ---------------------------------------------------------------------------
// Material Types
// ---------------------------------------------------------------------------

export const MaterialTypeSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  categoryId: z.string().min(1),
  defaultColor: z.string().optional(),
  tags: z.array(z.string()).default([]),
  /** Condition IDs that apply when a token enters a tile with this material. */
  conditionIds: z.array(z.string()).default([]),
});
export type MaterialType = z.infer<typeof MaterialTypeSchema>;

export const DEFAULT_MATERIAL_TYPES: MaterialType[] = [
  // Surface
  { id: "grass", name: "Grass", categoryId: "surface", defaultColor: "#3a5f3a", tags: [], conditionIds: [] },
  { id: "dirt", name: "Dirt", categoryId: "surface", defaultColor: "#8B7355", tags: [], conditionIds: [] },
  { id: "stone", name: "Stone", categoryId: "surface", defaultColor: "#708090", tags: [], conditionIds: [] },
  { id: "sand", name: "Sand", categoryId: "surface", defaultColor: "#D2B48C", tags: [], conditionIds: [] },
  { id: "mud", name: "Mud", categoryId: "surface", defaultColor: "#6B4226", tags: [], conditionIds: ["difficult"] },
  { id: "ice", name: "Ice", categoryId: "surface", defaultColor: "#B0E0E6", tags: [], conditionIds: ["slippery", "frozen"] },
  { id: "wood", name: "Wood", categoryId: "surface", defaultColor: "#A0522D", tags: [], conditionIds: [] },
  { id: "marble", name: "Marble", categoryId: "surface", defaultColor: "#E8E0D4", tags: [], conditionIds: [] },
  { id: "gold", name: "Gold", categoryId: "surface", defaultColor: "#FFD700", tags: [], conditionIds: [] },
  // Liquid
  { id: "shallow_water", name: "Shallow Water", categoryId: "liquid", defaultColor: "#4682B4", tags: [], conditionIds: ["difficult"] },
  { id: "deep_water", name: "Deep Water", categoryId: "liquid", defaultColor: "#1a3a5c", tags: [], conditionIds: ["difficult"] },
  { id: "lava", name: "Lava", categoryId: "liquid", defaultColor: "#FF4500", tags: [], conditionIds: ["burning"] },
  { id: "acid_pool", name: "Acid Pool", categoryId: "liquid", defaultColor: "#7FFF00", tags: [], conditionIds: ["acid"] },
  // Vegetation
  { id: "forest", name: "Forest", categoryId: "vegetation", defaultColor: "#228B22", tags: [], conditionIds: ["obscured"] },
  { id: "brambles", name: "Brambles", categoryId: "vegetation", defaultColor: "#556B2F", tags: [], conditionIds: ["difficult"] },
  { id: "swamp", name: "Swamp", categoryId: "vegetation", defaultColor: "#5F6B3A", tags: [], conditionIds: ["difficult", "obscured"] },
  { id: "biolum_fungus", name: "Biolum. Fungus", categoryId: "vegetation", defaultColor: "#00FF7F", tags: [], conditionIds: [] },
  // Structure
  { id: "cobblestone", name: "Cobblestone", categoryId: "structure", defaultColor: "#808080", tags: [], conditionIds: [] },
  { id: "brick", name: "Brick", categoryId: "structure", defaultColor: "#B22222", tags: [], conditionIds: [] },
  // Hazard
  { id: "fire", name: "Fire", categoryId: "hazard", defaultColor: "#FF6347", tags: [], conditionIds: ["burning"] },
  { id: "webbing", name: "Webbing", categoryId: "hazard", defaultColor: "#D3D3D3", tags: [], conditionIds: ["difficult"] },
  { id: "smoke", name: "Smoke", categoryId: "hazard", defaultColor: "#696969", tags: [], conditionIds: ["obscured"] },
  // Magical
  { id: "arcane", name: "Arcane", categoryId: "magical", defaultColor: "#9B59B6", tags: [], conditionIds: [] },
  { id: "dark_energy", name: "Dark Energy", categoryId: "magical", defaultColor: "#2C003E", tags: [], conditionIds: ["necrotic"] },
  { id: "holy_ground", name: "Holy Ground", categoryId: "magical", defaultColor: "#FFF8DC", tags: [], conditionIds: ["radiant"] },
  { id: "desecrated_ground", name: "Desecrated Ground", categoryId: "magical", defaultColor: "#3D0C02", tags: [], conditionIds: ["necrotic"] },
  { id: "teleport_sigil", name: "Teleport Sigil", categoryId: "magical", defaultColor: "#00CED1", tags: [], conditionIds: [] },
  { id: "resonant_crystal", name: "Resonant Crystal", categoryId: "magical", defaultColor: "#E0B0FF", tags: [], conditionIds: [] },
];

// ---------------------------------------------------------------------------
// Terrain Index Metadata — maps index 0-255 to material + label + hex
// ---------------------------------------------------------------------------

export const TerrainIndexMetaSchema = z.object({
  index: z.number().int().min(0).max(255),
  label: z.string(),
  hex: z.string(),
  materialId: z.string().optional(),
});
export type TerrainIndexMeta = z.infer<typeof TerrainIndexMetaSchema>;

// ---------------------------------------------------------------------------
// Materials Registry snapshot — included in game state for save/load
// ---------------------------------------------------------------------------

export const MaterialsRegistrySnapshot = z.object({
  categories: z.array(MaterialCategorySchema),
  types: z.array(MaterialTypeSchema),
  conditions: z.array(ConditionSchema),
  /** Maps terrain index -> materialId. Sparse — only assigned indices included. */
  indexToMaterial: z.record(z.string(), z.string()),
}).optional();
export type MaterialsRegistrySnapshot = z.infer<typeof MaterialsRegistrySnapshot>;

// ---------------------------------------------------------------------------
// NOTICE server event — emitted on token movement through conditioned terrain
// ---------------------------------------------------------------------------

export const S2C_Notice = z.object({
  type: z.literal("NOTICE"),
  seq: z.number().int().positive(),
  tokenId: z.string().min(1),
  tokenName: z.string(),
  conditionId: z.string().min(1),
  conditionLabel: z.string(),
  severity: ConditionSeverity,
  message: z.string(),
  at: Vec3Inline,
});
export type S2C_Notice = z.infer<typeof S2C_Notice>;

export function isNotice(msg: { type: string }): msg is S2C_Notice {
  return msg.type === "NOTICE";
}

// ---------------------------------------------------------------------------
// Biome enum + MapSpec for procedural generation
// ---------------------------------------------------------------------------

export const BiomeSchema = z.enum([
  "beach", "cave", "village", "mountain_pass", "forest", "swamp",
  "ruins", "desert", "arctic", "volcano", "ship", "city_streets",
  "coast_cave", "mixed_arena",
]);
export type Biome = z.infer<typeof BiomeSchema>;

export const TopologySchema = z.enum(["flat", "rolling", "cliffy"]);
export type Topology = z.infer<typeof TopologySchema>;

export const WaterPresenceSchema = z.enum(["none", "river", "coast", "lake"]);
export type WaterPresence = z.infer<typeof WaterPresenceSchema>;

export const ClutterDensitySchema = z.enum(["low", "medium", "high"]);
export type ClutterDensity = z.infer<typeof ClutterDensitySchema>;

export const EncounterStyleSchema = z.enum(["open", "chokepoints", "mixed"]);
export type EncounterStyle = z.infer<typeof EncounterStyleSchema>;

export const MapSpecSchema = z.object({
  w: z.number().int().min(10).max(500),
  h: z.number().int().min(10).max(500),
  d: z.number().int().min(1).max(500),
  seed: z.number().int(),
  biome: BiomeSchema,
  topology: TopologySchema.default("flat"),
  water: WaterPresenceSchema.default("none"),
  clutter: ClutterDensitySchema.default("medium"),
  encounterStyle: EncounterStyleSchema.default("mixed"),
  /** Optional short text notes for semi-custom generation. */
  notes: z.string().max(200).default(""),
});
export type MapSpec = z.infer<typeof MapSpecSchema>;

// ---------------------------------------------------------------------------
// GENERATE_MAP intent payload
// ---------------------------------------------------------------------------

export const GenerateMapPayload = z.object({
  spec: MapSpecSchema,
});
export type GenerateMapPayload = z.infer<typeof GenerateMapPayload>;

// ---------------------------------------------------------------------------
// Chunked terrain/fog for huge maps (Part 6)
// ---------------------------------------------------------------------------

/** Chunk coordinate: which chunk in the 3D chunk grid. */
export const ChunkCoordSchema = z.object({
  cx: z.number().int().nonnegative(),
  cy: z.number().int().nonnegative(),
  cz: z.number().int().nonnegative(),
});
export type ChunkCoord = z.infer<typeof ChunkCoordSchema>;

export const ChunkMetaSchema = z.object({
  /** Chunk size in cells per axis. */
  cw: z.number().int().positive(),
  ch: z.number().int().positive(),
  cd: z.number().int().positive(),
});
export type ChunkMeta = z.infer<typeof ChunkMetaSchema>;

export const TerrainChunkSchema = z.object({
  cx: z.number().int().nonnegative(),
  cy: z.number().int().nonnegative(),
  cz: z.number().int().nonnegative(),
  /** Base64-encoded Uint8Array of cw*ch*cd terrain values. */
  b64: z.string(),
});
export type TerrainChunk = z.infer<typeof TerrainChunkSchema>;

export const FogChunkSchema = z.object({
  cx: z.number().int().nonnegative(),
  cy: z.number().int().nonnegative(),
  cz: z.number().int().nonnegative(),
  /** Base64-encoded Uint8Array of cw*ch*cd fog values. */
  b64: z.string(),
});
export type FogChunk = z.infer<typeof FogChunkSchema>;

/** Threshold above which we use chunked storage instead of monolithic arrays. */
export const CHUNK_THRESHOLD_VOLUME = 200 * 200 * 16; // ~640K cells

/** Default chunk dimensions. */
export const DEFAULT_CHUNK_SIZE: ChunkMeta = { cw: 32, ch: 32, cd: 32 };

// ---------------------------------------------------------------------------
// Size presets for the Map Menu
// ---------------------------------------------------------------------------

export const MAP_SIZE_PRESETS: { label: string; w: number; h: number; d: number }[] = [
  { label: "80x80x4", w: 80, h: 80, d: 4 },
  { label: "120x120x8", w: 120, h: 120, d: 8 },
  { label: "200x200x16", w: 200, h: 200, d: 16 },
  { label: "300x300x32", w: 300, h: 300, d: 32 },
  { label: "500x500x64", w: 500, h: 500, d: 64 },
  { label: "500x500x500", w: 500, h: 500, d: 500 },
];

// ---------------------------------------------------------------------------
// Biome display metadata
// ---------------------------------------------------------------------------

export const BIOME_LABELS: Record<Biome, string> = {
  beach: "Beach",
  cave: "Cave",
  village: "Village",
  mountain_pass: "Mountain Pass",
  forest: "Forest",
  swamp: "Swamp",
  ruins: "Ruins",
  desert: "Desert",
  arctic: "Arctic",
  volcano: "Volcano",
  ship: "Ship / Boat",
  city_streets: "City Streets",
  coast_cave: "Coast + Cave",
  mixed_arena: "Mixed Arena",
};
