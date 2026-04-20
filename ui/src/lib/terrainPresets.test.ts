/**
 * Tests for terrain structure presets (stamps).
 *
 * Covers: rotation, expansion, dimension calculation, preset library integrity.
 */

import { describe, it, expect } from "vitest";
import {
  rotatePattern,
  expandPreset,
  getRotatedDimensions,
  TERRAIN_PRESETS,
  PRESET_CATEGORIES,
  type TerrainPreset,
} from "./terrainPresets.js";

// ---------------------------------------------------------------------------
// rotatePattern
// ---------------------------------------------------------------------------

describe("rotatePattern", () => {
  const L = [
    [1, 1, 1],
    [1, 0, 0],
  ];

  it("rotation 0 returns identity", () => {
    expect(rotatePattern(L, 0)).toEqual(L);
  });

  it("rotation 4 returns identity (full cycle)", () => {
    expect(rotatePattern(L, 4)).toEqual(L);
  });

  it("rotation 1 (90 CW) transposes correctly", () => {
    const r = rotatePattern(L, 1);
    // 2x3 -> 3x2
    expect(r.length).toBe(3);
    expect(r[0].length).toBe(2);
    expect(r).toEqual([
      [1, 1],
      [0, 1],
      [0, 1],
    ]);
  });

  it("rotation 2 (180) flips both axes", () => {
    const r = rotatePattern(L, 2);
    expect(r).toEqual([
      [0, 0, 1],
      [1, 1, 1],
    ]);
  });

  it("rotation 3 (270 CW / 90 CCW)", () => {
    const r = rotatePattern(L, 3);
    expect(r.length).toBe(3);
    expect(r[0].length).toBe(2);
    expect(r).toEqual([
      [1, 0],
      [1, 0],
      [1, 1],
    ]);
  });

  it("negative rotation wraps correctly", () => {
    // -1 mod 4 = 3
    expect(rotatePattern(L, -1)).toEqual(rotatePattern(L, 3));
  });

  it("single-cell pattern is invariant under rotation", () => {
    const single = [[1]];
    expect(rotatePattern(single, 1)).toEqual([[1]]);
    expect(rotatePattern(single, 2)).toEqual([[1]]);
    expect(rotatePattern(single, 3)).toEqual([[1]]);
  });
});

// ---------------------------------------------------------------------------
// expandPreset
// ---------------------------------------------------------------------------

describe("expandPreset", () => {
  const simplePreset: TerrainPreset = {
    id: "test_wall",
    name: "Test Wall",
    category: "basic",
    description: "3-cell wall",
    w: 3,
    h: 1,
    layers: {
      0: [[1, 1, 1]],
    },
  };

  it("expands at origin with no rotation", () => {
    const cells = expandPreset(simplePreset, 0, 0, 0);
    expect(cells).toEqual([
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: 2, y: 0, z: 0 },
    ]);
  });

  it("expands with origin offset", () => {
    const cells = expandPreset(simplePreset, 5, 3, 0);
    expect(cells).toEqual([
      { x: 5, y: 3, z: 0 },
      { x: 6, y: 3, z: 0 },
      { x: 7, y: 3, z: 0 },
    ]);
  });

  it("expands rotated 90 CW", () => {
    const cells = expandPreset(simplePreset, 0, 0, 1);
    // 3x1 rotated 90 CW -> 1x3
    expect(cells).toHaveLength(3);
    // All cells should be at x=0, different y values
    expect(cells.map((c) => c.x)).toEqual([0, 0, 0]);
    expect(cells.map((c) => c.y).sort()).toEqual([0, 1, 2]);
  });

  it("skips empty cells", () => {
    const sparse: TerrainPreset = {
      id: "sparse",
      name: "Sparse",
      category: "basic",
      description: "",
      w: 3,
      h: 1,
      layers: { 0: [[1, 0, 1]] },
    };
    const cells = expandPreset(sparse, 0, 0, 0);
    expect(cells).toEqual([
      { x: 0, y: 0, z: 0 },
      { x: 2, y: 0, z: 0 },
    ]);
  });

  it("handles multi-z presets", () => {
    const pillar: TerrainPreset = {
      id: "pillar",
      name: "Pillar",
      category: "basic",
      description: "",
      w: 1,
      h: 1,
      layers: { 0: [[1]], 1: [[1]], 2: [[1]] },
    };
    const cells = expandPreset(pillar, 2, 3, 0);
    expect(cells).toEqual([
      { x: 2, y: 3, z: 0 },
      { x: 2, y: 3, z: 1 },
      { x: 2, y: 3, z: 2 },
    ]);
  });
});

// ---------------------------------------------------------------------------
// getRotatedDimensions
// ---------------------------------------------------------------------------

describe("getRotatedDimensions", () => {
  const rect: TerrainPreset = {
    id: "rect",
    name: "Rect",
    category: "basic",
    description: "",
    w: 5,
    h: 3,
    layers: { 0: [] },
  };

  it("rotation 0 preserves dimensions", () => {
    expect(getRotatedDimensions(rect, 0)).toEqual({ w: 5, h: 3 });
  });

  it("rotation 1 swaps w and h", () => {
    expect(getRotatedDimensions(rect, 1)).toEqual({ w: 3, h: 5 });
  });

  it("rotation 2 preserves dimensions", () => {
    expect(getRotatedDimensions(rect, 2)).toEqual({ w: 5, h: 3 });
  });

  it("rotation 3 swaps w and h", () => {
    expect(getRotatedDimensions(rect, 3)).toEqual({ w: 3, h: 5 });
  });
});

// ---------------------------------------------------------------------------
// Preset library integrity
// ---------------------------------------------------------------------------

describe("preset library", () => {
  it("has at least 10 presets", () => {
    expect(TERRAIN_PRESETS.length).toBeGreaterThanOrEqual(10);
  });

  it("all preset IDs are unique", () => {
    const ids = TERRAIN_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("all presets have valid categories", () => {
    for (const p of TERRAIN_PRESETS) {
      expect(PRESET_CATEGORIES).toContain(p.category);
    }
  });

  it("all presets have non-empty layers", () => {
    for (const p of TERRAIN_PRESETS) {
      const layerKeys = Object.keys(p.layers);
      expect(layerKeys.length).toBeGreaterThan(0);
    }
  });

  it("all presets have w and h matching their first layer", () => {
    for (const p of TERRAIN_PRESETS) {
      const firstLayer = p.layers[0];
      if (!firstLayer || firstLayer.length === 0) continue;
      expect(firstLayer.length).toBe(p.h);
      expect(firstLayer[0].length).toBe(p.w);
    }
  });

  it("every category has at least one preset", () => {
    for (const cat of PRESET_CATEGORIES) {
      const count = TERRAIN_PRESETS.filter((p) => p.category === cat).length;
      expect(count).toBeGreaterThan(0);
    }
  });
});
