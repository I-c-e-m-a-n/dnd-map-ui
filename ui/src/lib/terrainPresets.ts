/**
 * Terrain Structure Presets (Stamps)
 *
 * Each preset defines a multi-cell pattern that can be batch-painted onto the map.
 * Patterns are defined as 2D arrays per z-level, where 1 = terrain, 0 = empty.
 * The origin (0,0) is the top-left corner of the pattern.
 *
 * Rotation applies 90-degree CW rotations to the pattern before placement.
 */

export interface TerrainPreset {
  id: string;
  name: string;
  category: "basic" | "room" | "fortification" | "natural";
  description: string;
  /** Pattern layers indexed by z-offset. Each layer is rows of columns (y then x). */
  layers: Record<number, number[][]>;
  /** Width in cells (before rotation) */
  w: number;
  /** Height in cells (before rotation) */
  h: number;
}

// ---------------------------------------------------------------------------
// Pattern helpers
// ---------------------------------------------------------------------------

/** Rotate a 2D pattern 90 degrees clockwise N times. */
export function rotatePattern(pattern: number[][], times: number): number[][] {
  let p = pattern;
  const n = ((times % 4) + 4) % 4;
  for (let i = 0; i < n; i++) {
    const rows = p.length;
    const cols = p[0]?.length ?? 0;
    const rotated: number[][] = [];
    for (let c = 0; c < cols; c++) {
      const newRow: number[] = [];
      for (let r = rows - 1; r >= 0; r--) {
        newRow.push(p[r][c]);
      }
      rotated.push(newRow);
    }
    p = rotated;
  }
  return p;
}

/** Expand a preset into cell coordinates relative to placement origin, with rotation. */
export function expandPreset(
  preset: TerrainPreset,
  originX: number,
  originY: number,
  rotation: number, // 0-3 (number of 90-degree CW rotations)
): { x: number; y: number; z: number }[] {
  const cells: { x: number; y: number; z: number }[] = [];
  for (const [zOffsetStr, layer] of Object.entries(preset.layers)) {
    const zOffset = Number(zOffsetStr);
    const rotated = rotatePattern(layer, rotation);
    for (let ry = 0; ry < rotated.length; ry++) {
      for (let rx = 0; rx < rotated[ry].length; rx++) {
        if (rotated[ry][rx] !== 0) {
          cells.push({
            x: originX + rx,
            y: originY + ry,
            z: zOffset,
          });
        }
      }
    }
  }
  return cells;
}

/** Get rotated dimensions of a preset. */
export function getRotatedDimensions(
  preset: TerrainPreset,
  rotation: number,
): { w: number; h: number } {
  const n = ((rotation % 4) + 4) % 4;
  if (n === 1 || n === 3) return { w: preset.h, h: preset.w };
  return { w: preset.w, h: preset.h };
}

// ---------------------------------------------------------------------------
// Preset Library
// ---------------------------------------------------------------------------

export const TERRAIN_PRESETS: TerrainPreset[] = [
  // -- Basic shapes --
  {
    id: "wall_3",
    name: "Wall (3)",
    category: "basic",
    description: "Straight wall segment, 3 cells long",
    w: 3, h: 1,
    layers: {
      0: [[1, 1, 1]],
    },
  },
  {
    id: "wall_5",
    name: "Wall (5)",
    category: "basic",
    description: "Straight wall segment, 5 cells long",
    w: 5, h: 1,
    layers: {
      0: [[1, 1, 1, 1, 1]],
    },
  },
  {
    id: "corner",
    name: "Corner",
    category: "basic",
    description: "L-shaped corner, 3x3",
    w: 3, h: 3,
    layers: {
      0: [
        [1, 1, 1],
        [1, 0, 0],
        [1, 0, 0],
      ],
    },
  },
  {
    id: "pillar",
    name: "Pillar",
    category: "basic",
    description: "Single cell rising 3 levels",
    w: 1, h: 1,
    layers: {
      0: [[1]],
      1: [[1]],
      2: [[1]],
    },
  },
  {
    id: "platform_3x3",
    name: "Platform 3x3",
    category: "basic",
    description: "Flat 3x3 platform",
    w: 3, h: 3,
    layers: {
      0: [
        [1, 1, 1],
        [1, 1, 1],
        [1, 1, 1],
      ],
    },
  },

  // -- Rooms --
  {
    id: "room_5x5",
    name: "Room 5x5",
    category: "room",
    description: "Enclosed 5x5 room with walls and open interior",
    w: 5, h: 5,
    layers: {
      0: [
        [1, 1, 1, 1, 1],
        [1, 0, 0, 0, 1],
        [1, 0, 0, 0, 1],
        [1, 0, 0, 0, 1],
        [1, 1, 1, 1, 1],
      ],
    },
  },
  {
    id: "room_7x7",
    name: "Room 7x7",
    category: "room",
    description: "Enclosed 7x7 room with walls and open interior",
    w: 7, h: 7,
    layers: {
      0: [
        [1, 1, 1, 1, 1, 1, 1],
        [1, 0, 0, 0, 0, 0, 1],
        [1, 0, 0, 0, 0, 0, 1],
        [1, 0, 0, 0, 0, 0, 1],
        [1, 0, 0, 0, 0, 0, 1],
        [1, 0, 0, 0, 0, 0, 1],
        [1, 1, 1, 1, 1, 1, 1],
      ],
    },
  },
  {
    id: "corridor_h",
    name: "Corridor (H)",
    category: "room",
    description: "Horizontal corridor, 7 long x 3 wide with walls",
    w: 7, h: 3,
    layers: {
      0: [
        [1, 1, 1, 1, 1, 1, 1],
        [0, 0, 0, 0, 0, 0, 0],
        [1, 1, 1, 1, 1, 1, 1],
      ],
    },
  },

  // -- Fortifications --
  {
    id: "tower_round",
    name: "Round Tower",
    category: "fortification",
    description: "Circular tower base with 2-level walls",
    w: 5, h: 5,
    layers: {
      0: [
        [0, 1, 1, 1, 0],
        [1, 0, 0, 0, 1],
        [1, 0, 0, 0, 1],
        [1, 0, 0, 0, 1],
        [0, 1, 1, 1, 0],
      ],
      1: [
        [0, 1, 1, 1, 0],
        [1, 0, 0, 0, 1],
        [1, 0, 0, 0, 1],
        [1, 0, 0, 0, 1],
        [0, 1, 1, 1, 0],
      ],
    },
  },
  {
    id: "battlement",
    name: "Battlement",
    category: "fortification",
    description: "Crenellated wall section, 7 cells",
    w: 7, h: 1,
    layers: {
      0: [[1, 1, 1, 1, 1, 1, 1]],
      1: [[1, 0, 1, 0, 1, 0, 1]],
    },
  },

  // -- Natural --
  {
    id: "hill",
    name: "Hill",
    category: "natural",
    description: "Stepped hill rising 2 levels",
    w: 5, h: 5,
    layers: {
      0: [
        [0, 1, 1, 1, 0],
        [1, 1, 1, 1, 1],
        [1, 1, 1, 1, 1],
        [1, 1, 1, 1, 1],
        [0, 1, 1, 1, 0],
      ],
      1: [
        [0, 0, 0, 0, 0],
        [0, 1, 1, 1, 0],
        [0, 1, 1, 1, 0],
        [0, 1, 1, 1, 0],
        [0, 0, 0, 0, 0],
      ],
    },
  },
  {
    id: "stairs_3",
    name: "Stairs (3)",
    category: "natural",
    description: "3-step staircase rising 3 levels",
    w: 3, h: 1,
    layers: {
      0: [[1, 1, 1]],
      1: [[0, 1, 1]],
      2: [[0, 0, 1]],
    },
  },
  {
    id: "bridge_5",
    name: "Bridge (5)",
    category: "natural",
    description: "Elevated bridge, 5 long, at z+1",
    w: 5, h: 3,
    layers: {
      0: [
        [1, 0, 0, 0, 1],
        [0, 0, 0, 0, 0],
        [1, 0, 0, 0, 1],
      ],
      1: [
        [1, 1, 1, 1, 1],
        [1, 1, 1, 1, 1],
        [1, 1, 1, 1, 1],
      ],
    },
  },
];

export const PRESET_CATEGORIES = ["basic", "room", "fortification", "natural"] as const;
export type PresetCategory = (typeof PRESET_CATEGORIES)[number];

export const PRESET_CATEGORY_LABELS: Record<PresetCategory, string> = {
  basic: "Basic",
  room: "Rooms",
  fortification: "Fortifications",
  natural: "Natural",
};
