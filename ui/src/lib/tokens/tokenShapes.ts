/**
 * Token Shape Registry — canonical shape definitions, grouping, labels, and SVG glyph paths.
 *
 * This is the single source of truth for shape metadata on the client side.
 * The actual 3D geometry builders live in tokenMeshFactory.tsx.
 */

import type { TokenShape } from "../../store/map3dStore.js";

// ---------------------------------------------------------------------------
// Shape group definition
// ---------------------------------------------------------------------------

export interface ShapeGroupDef {
  label: string;
  shapes: TokenShape[];
}

export interface ShapeEntry {
  shape: TokenShape;
  label: string;
  group: string;
  /** Mini SVG path for dropdown glyph (16x16 viewBox). */
  svgPath: string;
}

// ---------------------------------------------------------------------------
// Grouped shape list (order matters for dropdown rendering)
// ---------------------------------------------------------------------------

export const SHAPE_GROUPS: ShapeGroupDef[] = [
  {
    label: "Primitives",
    shapes: ["cylinder", "cube"],
  },
  {
    label: "Humanoid",
    shapes: ["humanoid", "biped", "armored", "robed", "archer", "assassin", "brute"],
  },
  {
    label: "Creature Types",
    shapes: [
      "aberration", "beast", "celestial", "construct", "dragon",
      "elemental", "fey", "fiend", "giant", "monstrosity", "ooze", "plant", "undead",
    ],
  },
  {
    label: "Animals",
    shapes: ["quadruped", "bird", "serpent", "canine", "feline", "ursine", "equine", "bovine", "simian", "rodent"],
  },
  {
    label: "Body Plans",
    shapes: [
      "insectoid", "arachnid", "crustacean", "aquatic", "amphibian",
      "avian_humanoid", "reptilian_humanoid", "worm", "slug", "tentacled",
      "multiheaded", "winged", "centaur", "drider", "golem", "plant_treant",
    ],
  },
  {
    label: "Utility",
    shapes: [
      "pc_marker", "npc_marker", "summon_minion", "familiar", "mount_vehicle",
      "boss_legendary", "objective_loot", "trap_hazard", "portal_pad", "spawn_point",
    ],
  },
];

// ---------------------------------------------------------------------------
// Human-readable labels
// ---------------------------------------------------------------------------

const SHAPE_LABELS: Record<TokenShape, string> = {
  // Primitives
  cylinder: "Cylinder",
  cube: "Cube",
  // Humanoid
  humanoid: "Humanoid",
  biped: "Biped",
  armored: "Armored",
  robed: "Robed",
  archer: "Archer",
  assassin: "Assassin",
  brute: "Brute",
  // Creature Types
  aberration: "Aberration",
  beast: "Beast",
  celestial: "Celestial",
  construct: "Construct",
  dragon: "Dragon",
  elemental: "Elemental",
  fey: "Fey",
  fiend: "Fiend",
  giant: "Giant",
  monstrosity: "Monstrosity",
  ooze: "Ooze",
  plant: "Plant",
  undead: "Undead",
  // Animals
  quadruped: "Quadruped",
  bird: "Bird",
  serpent: "Serpent",
  canine: "Canine",
  feline: "Feline",
  ursine: "Ursine",
  equine: "Equine",
  bovine: "Bovine",
  simian: "Simian",
  rodent: "Rodent",
  // Body Plans
  insectoid: "Insectoid",
  arachnid: "Arachnid",
  crustacean: "Crustacean",
  aquatic: "Aquatic",
  amphibian: "Amphibian",
  avian_humanoid: "Avian Humanoid",
  reptilian_humanoid: "Reptilian Humanoid",
  worm: "Worm",
  slug: "Slug",
  tentacled: "Tentacled",
  multiheaded: "Multi-headed",
  winged: "Winged",
  centaur: "Centaur",
  drider: "Drider",
  golem: "Golem",
  plant_treant: "Treant",
  // Utility
  pc_marker: "PC Marker",
  npc_marker: "NPC Marker",
  summon_minion: "Summon / Minion",
  familiar: "Familiar",
  mount_vehicle: "Mount / Vehicle",
  boss_legendary: "Boss / Legendary",
  objective_loot: "Objective / Loot",
  trap_hazard: "Trap / Hazard",
  portal_pad: "Portal Pad",
  spawn_point: "Spawn Point",
};

// ---------------------------------------------------------------------------
// SVG glyph paths — simple iconic silhouettes in a 16x16 viewBox.
// Kept minimal: each is a single path or two for dropdown thumbnails.
// ---------------------------------------------------------------------------

const SHAPE_SVG: Record<TokenShape, string> = {
  // Primitives
  cylinder: "M4 12V6a4 4 0 018 0v6a4 4 0 01-8 0z",
  cube: "M3 4h10v8H3zM3 4l2-2h10l-2 2M13 4l2-2v8l-2 2",
  // Humanoid
  humanoid: "M8 3a2 2 0 100 4 2 2 0 000-4zM5 9h6l1 5H4z",
  biped: "M8 3a1.5 1.5 0 100 3 1.5 1.5 0 000-3zM5.5 8h5l.5 6h-6z",
  armored: "M8 3a2 2 0 100 4 2 2 0 000-4zM4 9h8l1 5H3zM5 9v-1h6v1",
  robed: "M8 3a2 2 0 100 4 2 2 0 000-4zM5 7l-1 7h8l-1-7z",
  archer: "M8 3a2 2 0 100 4 2 2 0 000-4zM5 9h6l1 5H4zM12 4v8",
  assassin: "M8 2l2 3H6zM5 7h6l1 7H4z",
  brute: "M8 3a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM3 10h10l1 4H2z",
  // Creature Types
  aberration: "M8 4a4 4 0 100 8 4 4 0 000-8zM5 6l-2-3M11 6l2-3M6 12l-1 2M10 12l1 2",
  beast: "M3 7h10v4H3zM4 11v2M12 11v2M12 7l2-1",
  celestial: "M8 5a2 2 0 100 4 2 2 0 000-4zM5 9h6l1 4H4zM4 7a6 3 0 010-3M12 7a6 3 0 000-3M6 3h4",
  construct: "M4 4h8v8H4zM6 6h4v4H6z",
  dragon: "M3 7h10v3H3zM1 7l3-3M12 7l3-3M7 10l1 3",
  elemental: "M8 3l4 5-4 5-4-5z",
  fey: "M8 4a1.5 1.5 0 100 3 1.5 1.5 0 000-3zM6 8h4l.5 6h-5zM6 4l-2-2M10 4l2-2",
  fiend: "M8 4a2 2 0 100 4 2 2 0 000-4zM4 10h8l1 4H3zM5 4l-1-2M11 4l1-2",
  giant: "M8 2a3 3 0 100 6 3 3 0 000-6zM3 10h10l1 4H2z",
  monstrosity: "M3 6h10v5H3zM5 5l-1-2M8 5V2M11 5l1-2M4 11v2M12 11v2",
  ooze: "M4 8c0-3 8-3 8 0s-2 5-4 5-4-2-4-5z",
  plant: "M8 8v5M5 4a3 3 0 016 0c1 2-1 4-3 4s-4-2-3-4z",
  undead: "M8 3a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM6 5.5h.5M9.5 5.5h.5M5 10h6l.5 4h-7z",
  // Animals
  quadruped: "M3 6h10v4H3zM4 10v3M6 10v3M10 10v3M12 10v3M13 6l1.5-1",
  bird: "M8 6a2 2 0 100 4 2 2 0 000-4zM4 8l-2-1M12 8l2-1M8 6l1-2",
  serpent: "M3 10c2-4 4-6 5-6s3 2 5 6M8 4v-1",
  canine: "M3 7h9v4H3zM4 11v2M11 11v2M12 7l2-2 1 0",
  feline: "M4 7h8v3H4zM5 10v2M11 10v2M11 7l1-3M5 7l-1-3",
  ursine: "M3 6h10v5H3zM4 11v2M12 11v2M5 5a1 1 0 100 2M11 5a1 1 0 110 2",
  equine: "M3 7h8v4H3zM4 11v3M10 11v3M11 7l3-4",
  bovine: "M3 7h10v4H3zM4 11v2M12 11v2M5 7l-2-3M11 7l2-3",
  simian: "M8 3a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM5 10h6v3H5zM4 5a1 1 0 100 2M12 5a1 1 0 110 2",
  rodent: "M5 7h6v4H5zM6 11v2M10 11v2M5 7l-1-1M11 7l1-1M5 8l-2 0M11 8l2 0",
  // Body Plans
  insectoid: "M6 6h4v5H6zM5 7l-2-1M5 9l-2 1M11 7l2-1M11 9l2 1M5 11l-1 2M11 11l1 2",
  arachnid: "M6 6h4v4H6zM5 7l-3-1M5 9l-3 1M11 7l3-1M11 9l3 1M5 6l-2-2M11 6l2-2M5 10l-2 2M11 10l2 2",
  crustacean: "M4 7h8v4H4zM3 7l-1-3 2 0M13 7l1-3-2 0M5 11v2M11 11v2",
  aquatic: "M4 8c0-2 4-4 4-4s4 2 4 4-2 4-4 4-4-2-4-4zM8 4v-1M12 8l2 1",
  amphibian: "M4 7h8v4H4zM5 11v2M11 11v2M4 7a2 2 0 110-2M12 7a2 2 0 100-2",
  avian_humanoid: "M8 3a2 2 0 100 4 2 2 0 000-4zM5 9h6l1 5H4zM3 8l-1-2M13 8l1-2",
  reptilian_humanoid: "M8 3a2 2 0 100 4 2 2 0 000-4zM5 9h6l1 5H4zM8 3l1-2M7 3v-1M9 3v-1",
  worm: "M4 12c0-2 1-4 2-5s2-2 2-4 2 2 2 4 2 5c0 2-4 2-8 0z",
  slug: "M4 9c0-2 8-2 8 0s-2 4-4 4-4-2-4-4zM6 7v-2M10 7v-2",
  tentacled: "M8 6a3 3 0 100 6 3 3 0 000-6zM5 11l-2 3M7 12l-1 3M9 12l1 3M11 11l2 3",
  multiheaded: "M5 5a2 2 0 100 4M8 4a2 2 0 100 4M11 5a2 2 0 100 4M5 10h6v3H5z",
  winged: "M8 5a2 2 0 100 4 2 2 0 000-4zM5 9h6l1 4H4zM3 7l-2-2M13 7l2-2",
  centaur: "M3 8h7v3H3zM4 11v2M9 11v2M10 6a2 2 0 100 4 2 2 0 000-4zM10 4V2",
  drider: "M6 3a2 2 0 104 0 2 2 0 00-4 0zM5 7h6v4H5zM4 8l-3 2M4 10l-3 2M12 8l3 2M12 10l3 2",
  golem: "M5 3h6v4H5zM4 7h8v5H4zM5 12v2M11 12v2",
  plant_treant: "M7 8v5M5 3a3 3 0 016 0c1 2-1 5-3 5s-4-3-3-5zM5 8l-2 1M11 8l2 1",
  // Utility
  pc_marker: "M8 2a6 6 0 100 12 6 6 0 000-12zM8 5a2 2 0 100 4 2 2 0 000-4z",
  npc_marker: "M8 3a5 5 0 100 10 5 5 0 000-10zM8 7a1 1 0 100 2 1 1 0 000-2z",
  summon_minion: "M8 2l3 5H5zM6 9h4v4H6z",
  familiar: "M8 3l2 4-2 4-2-4zM4 7h8",
  mount_vehicle: "M3 7h10v4H3zM5 11a1.5 1.5 0 100 3 1.5 1.5 0 000-3zM11 11a1.5 1.5 0 100 3 1.5 1.5 0 000-3z",
  boss_legendary: "M8 2l1.5 3h3l-2.5 2 1 3L8 8.5 5 10l1-3-2.5-2h3z",
  objective_loot: "M4 6h8v6H4zM4 6l1-2h6l1 2M7 6v-2M9 6v-2",
  trap_hazard: "M8 2l6 10H2zM8 6v3M8 11v1",
  portal_pad: "M8 4a4 4 0 100 8 4 4 0 000-8zM8 6a2 2 0 100 4 2 2 0 000-4zM8 7a1 1 0 100 2 1 1 0 000-2z",
  spawn_point: "M8 2v4M8 10v4M2 8h4M10 8h4M4 4l2.5 2.5M9.5 9.5L12 12M12 4l-2.5 2.5M6.5 9.5L4 12",
};

// ---------------------------------------------------------------------------
// Build the flat registry from groups
// ---------------------------------------------------------------------------

const _registry = new Map<TokenShape, ShapeEntry>();

for (const group of SHAPE_GROUPS) {
  for (const shape of group.shapes) {
    _registry.set(shape, {
      shape,
      label: SHAPE_LABELS[shape] ?? shape,
      group: group.label,
      svgPath: SHAPE_SVG[shape] ?? "M4 4h8v8H4z",
    });
  }
}

/** Get metadata for a single shape. */
export function getShapeEntry(shape: TokenShape): ShapeEntry {
  return _registry.get(shape) ?? {
    shape,
    label: shape,
    group: "Unknown",
    svgPath: "M4 4h8v8H4z",
  };
}

/** Get all shape entries as a flat array. */
export function getAllShapeEntries(): ShapeEntry[] {
  return Array.from(_registry.values());
}

/** Human-readable label for a shape. */
export function shapeLabel(shape: TokenShape): string {
  return SHAPE_LABELS[shape] ?? shape;
}

/** SVG path string for a shape glyph. */
export function shapeSvgPath(shape: TokenShape): string {
  return SHAPE_SVG[shape] ?? "M4 4h8v8H4z";
}

// ---------------------------------------------------------------------------
// Migration: map old/unknown shape strings to nearest canonical shape
// ---------------------------------------------------------------------------

const LEGACY_SHAPE_MAP: Record<string, TokenShape> = {
  // No legacy shapes currently need mapping — all old shapes are still valid.
  // If a save file contains an unknown string, it falls back to "cylinder".
};

/** Resolve a shape string from saved data. Returns canonical shape or "cylinder" fallback. */
export function migrateShape(raw: string): TokenShape {
  if (_registry.has(raw as TokenShape)) return raw as TokenShape;
  const mapped = LEGACY_SHAPE_MAP[raw];
  if (mapped) {
    console.warn(`[tokenShapes] migrated legacy shape "${raw}" -> "${mapped}"`);
    return mapped;
  }
  console.warn(`[tokenShapes] unknown shape "${raw}", falling back to "cylinder"`);
  return "cylinder";
}
