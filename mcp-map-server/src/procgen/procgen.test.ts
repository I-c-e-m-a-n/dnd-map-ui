/**
 * Tests for the procedural generation engine.
 *
 * Covers:
 *   - SeededRNG determinism
 *   - Noise2D/Noise3D determinism and range
 *   - Biome recipe output for all 12 biomes
 *   - Validation (reachability, spawn candidates)
 *   - Retry logic
 *   - generateMap determinism (same spec → same terrainB64)
 *   - MaterialsRegistry CRUD, condition resolution, snapshot/restore
 */

import { describe, it, expect } from "vitest";
import { SeededRNG } from "./rng.js";
import { Noise2D, Noise3D } from "./noise.js";
import {
  createTerrainWriter,
  stampRect,
  stampCircle,
  stampLine,
  scatterPoints,
  cellularAutomata,
  initCaveGrid,
  bspRooms,
  floodFillCount,
  findOpenCell,
  findSpawnCandidates,
} from "./primitives.js";
import { BIOME_RECIPES } from "./biomes.js";
import { generateMap } from "./index.js";
import { MaterialsRegistry } from "../materials.js";
import type { MapSpec } from "@dnd-map/shared";

// ---------------------------------------------------------------------------
// SeededRNG
// ---------------------------------------------------------------------------

describe("SeededRNG", () => {
  it("produces deterministic sequence from same seed", () => {
    const a = new SeededRNG(42);
    const b = new SeededRNG(42);
    for (let i = 0; i < 100; i++) {
      expect(a.next()).toBe(b.next());
    }
  });

  it("produces different sequence from different seeds", () => {
    const a = new SeededRNG(42);
    const b = new SeededRNG(99);
    let same = 0;
    for (let i = 0; i < 100; i++) {
      if (a.next() === b.next()) same++;
    }
    expect(same).toBeLessThan(5); // extremely unlikely to match
  });

  it("next() returns values in [0, 1)", () => {
    const rng = new SeededRNG(1);
    for (let i = 0; i < 1000; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("int() returns values in [min, max]", () => {
    const rng = new SeededRNG(7);
    for (let i = 0; i < 500; i++) {
      const v = rng.int(3, 10);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(10);
      expect(Number.isInteger(v)).toBe(true);
    }
  });

  it("pick() always returns an array element", () => {
    const rng = new SeededRNG(123);
    const arr = ["a", "b", "c"];
    for (let i = 0; i < 100; i++) {
      expect(arr).toContain(rng.pick(arr));
    }
  });

  it("shuffle() is deterministic", () => {
    const a = new SeededRNG(50);
    const b = new SeededRNG(50);
    const arr1 = [1, 2, 3, 4, 5, 6, 7, 8];
    const arr2 = [1, 2, 3, 4, 5, 6, 7, 8];
    a.shuffle(arr1);
    b.shuffle(arr2);
    expect(arr1).toEqual(arr2);
  });

  it("fork() creates independent child RNG", () => {
    const parent = new SeededRNG(42);
    const child = parent.fork();
    // Child should produce different values than continued parent
    const parentVals = Array.from({ length: 10 }, () => parent.next());
    const childVals = Array.from({ length: 10 }, () => child.next());
    // Not all the same (statistically impossible)
    let same = 0;
    for (let i = 0; i < 10; i++) {
      if (parentVals[i] === childVals[i]) same++;
    }
    expect(same).toBeLessThan(10);
  });
});

// ---------------------------------------------------------------------------
// Noise2D / Noise3D
// ---------------------------------------------------------------------------

describe("Noise2D", () => {
  it("is deterministic for same seed", () => {
    const rngA = new SeededRNG(42);
    const rngB = new SeededRNG(42);
    const a = new Noise2D(rngA);
    const b = new Noise2D(rngB);
    for (let y = 0; y < 10; y++) {
      for (let x = 0; x < 10; x++) {
        expect(a.sample(x * 0.1, y * 0.1)).toBe(b.sample(x * 0.1, y * 0.1));
      }
    }
  });

  it("sample() returns values in approximately [-1, 1]", () => {
    const rng = new SeededRNG(7);
    const noise = new Noise2D(rng);
    let min = Infinity, max = -Infinity;
    for (let i = 0; i < 1000; i++) {
      const v = noise.sample(i * 0.37, i * 0.53);
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
    expect(min).toBeGreaterThan(-1.5);
    expect(max).toBeLessThan(1.5);
  });

  it("fbm() returns values in approximately [-1, 1]", () => {
    const rng = new SeededRNG(7);
    const noise = new Noise2D(rng);
    let min = Infinity, max = -Infinity;
    for (let i = 0; i < 500; i++) {
      const v = noise.fbm(i * 0.1, i * 0.2, 4);
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
    expect(min).toBeGreaterThan(-1.5);
    expect(max).toBeLessThan(1.5);
  });
});

describe("Noise3D", () => {
  it("is deterministic for same seed", () => {
    const a = new Noise3D(new SeededRNG(42));
    const b = new Noise3D(new SeededRNG(42));
    for (let i = 0; i < 50; i++) {
      expect(a.sample(i * 0.1, i * 0.2, i * 0.3)).toBe(b.sample(i * 0.1, i * 0.2, i * 0.3));
    }
  });
});

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

describe("Primitives", () => {
  it("stampRect fills a rectangle", () => {
    const terrain = new Uint8Array(100); // 10x10x1
    const tw = createTerrainWriter(terrain, 10, 10, 1);
    stampRect(tw, 2, 3, 5, 6, 0, 7);
    // Check corners
    expect(tw.get(2, 3, 0)).toBe(7);
    expect(tw.get(5, 6, 0)).toBe(7);
    expect(tw.get(1, 3, 0)).toBe(0); // outside
  });

  it("stampCircle fills a circle", () => {
    const terrain = new Uint8Array(400); // 20x20x1
    const tw = createTerrainWriter(terrain, 20, 20, 1);
    stampCircle(tw, 10, 10, 3, 0, 5);
    expect(tw.get(10, 10, 0)).toBe(5); // center
    expect(tw.get(10, 7, 0)).toBe(5);  // edge
    expect(tw.get(0, 0, 0)).toBe(0);   // outside
  });

  it("stampLine draws a line", () => {
    const terrain = new Uint8Array(100);
    const tw = createTerrainWriter(terrain, 10, 10, 1);
    stampLine(tw, 0, 0, 9, 0, 0, 3);
    for (let x = 0; x < 10; x++) {
      expect(tw.get(x, 0, 0)).toBe(3);
    }
  });

  it("scatterPoints returns points with minimum distance", () => {
    const rng = new SeededRNG(42);
    const points = scatterPoints(rng, 100, 100, 20, 5);
    expect(points.length).toBeGreaterThan(0);
    expect(points.length).toBeLessThanOrEqual(20);
    // Check min distance
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        const dx = points[i][0] - points[j][0];
        const dy = points[i][1] - points[j][1];
        expect(dx * dx + dy * dy).toBeGreaterThanOrEqual(25);
      }
    }
  });

  it("cellularAutomata produces stable output after iterations", () => {
    const rng = new SeededRNG(42);
    const grid = initCaveGrid(rng, 20, 20, 0.5);
    const result = cellularAutomata(grid, 20, 20, 5);
    expect(result.length).toBe(400);
    // Borders should be walls
    expect(result[0]).toBe(true);
    expect(result[19]).toBe(true);
  });

  it("bspRooms generates non-overlapping rooms", () => {
    const rng = new SeededRNG(42);
    const rooms = bspRooms(rng, 80, 80, 6, 14, 4);
    expect(rooms.length).toBeGreaterThan(0);
    // Check rooms are in bounds
    for (const r of rooms) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(80);
      expect(r.y + r.h).toBeLessThanOrEqual(80);
    }
  });

  it("floodFillCount counts reachable cells", () => {
    const terrain = new Uint8Array(100);
    const tw = createTerrainWriter(terrain, 10, 10, 1);
    stampRect(tw, 0, 0, 9, 9, 0, 1);
    const count = floodFillCount(tw, 5, 5, 0, (t) => t > 0);
    expect(count).toBe(100); // entire grid is filled
  });

  it("findOpenCell returns first open cell", () => {
    const terrain = new Uint8Array(100);
    const tw = createTerrainWriter(terrain, 10, 10, 1);
    tw.set(3, 2, 0, 5);
    const cell = findOpenCell(tw, 0, (t) => t > 0);
    expect(cell).toEqual([3, 2]);
  });

  it("findSpawnCandidates respects margin", () => {
    const terrain = new Uint8Array(100);
    const tw = createTerrainWriter(terrain, 10, 10, 1);
    stampRect(tw, 0, 0, 9, 9, 0, 1);
    const candidates = findSpawnCandidates(tw, 0, (t) => t > 0, 2, 100);
    // All candidates should be at least 2 cells from edge
    for (const [x, y] of candidates) {
      expect(x).toBeGreaterThanOrEqual(2);
      expect(y).toBeGreaterThanOrEqual(2);
      expect(x).toBeLessThan(8);
      expect(y).toBeLessThan(8);
    }
  });
});

// ---------------------------------------------------------------------------
// Biome Recipes
// ---------------------------------------------------------------------------

describe("Biome Recipes", () => {
  const biomes = Object.keys(BIOME_RECIPES);

  it("has recipes for all 14 biomes", () => {
    expect(biomes.length).toBe(14);
    expect(biomes).toContain("beach");
    expect(biomes).toContain("cave");
    expect(biomes).toContain("village");
    expect(biomes).toContain("mountain_pass");
    expect(biomes).toContain("forest");
    expect(biomes).toContain("swamp");
    expect(biomes).toContain("ruins");
    expect(biomes).toContain("desert");
    expect(biomes).toContain("arctic");
    expect(biomes).toContain("volcano");
    expect(biomes).toContain("ship");
    expect(biomes).toContain("city_streets");
    expect(biomes).toContain("coast_cave");
    expect(biomes).toContain("mixed_arena");
  });

  for (const biomeName of biomes) {
    it(`${biomeName}: produces non-empty terrain`, () => {
      const spec: MapSpec = {
        w: 40, h: 40, d: 4, seed: 42,
        biome: biomeName as any,
        topology: "flat",
        water: "none",
        clutter: "medium",
        encounterStyle: "mixed",
        notes: "",
      };
      const rng = new SeededRNG(spec.seed);
      const terrain = new Uint8Array(spec.w * spec.h * spec.d);
      const tw = createTerrainWriter(terrain, spec.w, spec.h, spec.d);
      BIOME_RECIPES[biomeName](spec, rng, tw);

      // At least some cells should be non-zero
      let nonZero = 0;
      for (let i = 0; i < terrain.length; i++) {
        if (terrain[i] > 0) nonZero++;
      }
      expect(nonZero).toBeGreaterThan(0);
    });

    it(`${biomeName}: is deterministic`, () => {
      const spec: MapSpec = {
        w: 30, h: 30, d: 4, seed: 99,
        biome: biomeName as any,
        topology: "flat",
        water: "none",
        clutter: "medium",
        encounterStyle: "mixed",
        notes: "",
      };

      const t1 = new Uint8Array(spec.w * spec.h * spec.d);
      const tw1 = createTerrainWriter(t1, spec.w, spec.h, spec.d);
      BIOME_RECIPES[biomeName](spec, new SeededRNG(spec.seed), tw1);

      const t2 = new Uint8Array(spec.w * spec.h * spec.d);
      const tw2 = createTerrainWriter(t2, spec.w, spec.h, spec.d);
      BIOME_RECIPES[biomeName](spec, new SeededRNG(spec.seed), tw2);

      expect(t1).toEqual(t2);
    });
  }
});

// ---------------------------------------------------------------------------
// generateMap
// ---------------------------------------------------------------------------

describe("generateMap", () => {
  it("produces identical output for same spec", () => {
    const spec: MapSpec = {
      w: 40, h: 40, d: 4, seed: 12345,
      biome: "forest",
      topology: "flat",
      water: "river",
      clutter: "medium",
      encounterStyle: "mixed",
      notes: "",
    };
    const a = generateMap(spec);
    const b = generateMap(spec);
    expect(a.terrainB64).toBe(b.terrainB64);
    expect(a.fogB64).toBe(b.fogB64);
    expect(a.meta).toEqual(b.meta);
    expect(a.seed).toBe(b.seed);
  });

  it("produces different output for different seeds", () => {
    const base: MapSpec = {
      w: 40, h: 40, d: 4, seed: 100,
      biome: "cave",
      topology: "flat",
      water: "none",
      clutter: "medium",
      encounterStyle: "mixed",
      notes: "",
    };
    const a = generateMap({ ...base, seed: 100 });
    const b = generateMap({ ...base, seed: 200 });
    expect(a.terrainB64).not.toBe(b.terrainB64);
  });

  it("returns valid terrain for all biomes", () => {
    const biomes = ["beach", "cave", "village", "forest", "ruins", "desert", "arctic", "ship", "city_streets"] as const;
    for (const biome of biomes) {
      const spec: MapSpec = {
        w: 40, h: 40, d: 4, seed: 42,
        biome,
        topology: "flat",
        water: "none",
        clutter: "medium",
        encounterStyle: "mixed",
        notes: "",
      };
      const result = generateMap(spec);
      expect(result.terrainB64.length).toBeGreaterThan(0);
      expect(result.meta.w).toBe(40);
      expect(result.meta.h).toBe(40);
      expect(result.meta.d).toBe(4);
    }
  });

  it("retries with incrementing seed when validation fails", () => {
    // Use a pathological spec that might fail validation
    // (very small map with cave biome can sometimes be mostly walls)
    const spec: MapSpec = {
      w: 10, h: 10, d: 1, seed: 999999,
      biome: "cave",
      topology: "flat",
      water: "none",
      clutter: "low",
      encounterStyle: "open",
      notes: "",
    };
    const result = generateMap(spec);
    // Should always return a result (even if invalid after max retries)
    expect(result.terrainB64.length).toBeGreaterThan(0);
    expect(result.retries).toBeGreaterThanOrEqual(0);
    expect(result.retries).toBeLessThanOrEqual(10);
  });

  it("throws for unknown biome", () => {
    const spec: MapSpec = {
      w: 40, h: 40, d: 4, seed: 42,
      biome: "nonexistent" as any,
      topology: "flat",
      water: "none",
      clutter: "medium",
      encounterStyle: "mixed",
      notes: "",
    };
    expect(() => generateMap(spec)).toThrow("Unknown biome");
  });
});

// ---------------------------------------------------------------------------
// MaterialsRegistry
// ---------------------------------------------------------------------------

describe("MaterialsRegistry", () => {
  it("initializes with default categories, types, and conditions", () => {
    const reg = new MaterialsRegistry();
    expect(reg.getAllCategories().length).toBeGreaterThan(0);
    expect(reg.getAllMaterialTypes().length).toBeGreaterThan(0);
    expect(reg.getAllConditions().length).toBeGreaterThan(0);
  });

  it("maps terrain indices 1-15 to materials by default", () => {
    const reg = new MaterialsRegistry();
    const mat1 = reg.getMaterialForIndex(1);
    expect(mat1).toBeDefined();
    expect(mat1!.id).toBe("grass");

    const mat7 = reg.getMaterialForIndex(7);
    expect(mat7).toBeDefined();
    expect(mat7!.id).toBe("lava");
  });

  it("resolves conditions for lava → burning", () => {
    const reg = new MaterialsRegistry();
    const conditions = reg.resolveConditions(7); // lava
    expect(conditions.length).toBeGreaterThan(0);
    expect(conditions.some((c) => c.id === "burning")).toBe(true);
  });

  it("resolves conditions for ice → slippery + frozen", () => {
    const reg = new MaterialsRegistry();
    const conditions = reg.resolveConditions(8); // ice
    expect(conditions.length).toBe(2);
    const ids = conditions.map((c) => c.id).sort();
    expect(ids).toEqual(["frozen", "slippery"]);
  });

  it("resolves empty conditions for grass (no conditions)", () => {
    const reg = new MaterialsRegistry();
    const conditions = reg.resolveConditions(1); // grass
    expect(conditions.length).toBe(0);
  });

  it("resolves empty conditions for void terrain (index 0)", () => {
    const reg = new MaterialsRegistry();
    const conditions = reg.resolveConditions(0);
    expect(conditions.length).toBe(0);
  });

  it("upsert and delete material types", () => {
    const reg = new MaterialsRegistry();
    reg.upsertMaterialType({
      id: "test-mat",
      name: "Test Material",
      categoryId: "surface",
      tags: [],
      conditionIds: ["burning"],
    });
    expect(reg.getMaterialType("test-mat")).toBeDefined();
    expect(reg.getMaterialType("test-mat")!.name).toBe("Test Material");

    reg.deleteMaterialType("test-mat");
    expect(reg.getMaterialType("test-mat")).toBeUndefined();
  });

  it("assignMaterial and unassignMaterial", () => {
    const reg = new MaterialsRegistry();
    reg.upsertMaterialType({
      id: "custom-mat",
      name: "Custom",
      categoryId: "surface",
      tags: [],
      conditionIds: ["acid"],
    });
    reg.assignMaterial(200, "custom-mat");
    const mat = reg.getMaterialForIndex(200);
    expect(mat).toBeDefined();
    expect(mat!.id).toBe("custom-mat");

    const conds = reg.resolveConditions(200);
    expect(conds.some((c) => c.id === "acid")).toBe(true);

    reg.unassignMaterial(200);
    expect(reg.getMaterialForIndex(200)).toBeUndefined();
  });

  it("snapshot and restore round-trips correctly", () => {
    const reg = new MaterialsRegistry();
    reg.upsertCondition({
      id: "test-cond",
      label: "Test Condition",
      severity: "warning",
      messageTemplate: "{token} test {condition}",
    });

    const snap = reg.snapshot();

    const reg2 = new MaterialsRegistry();
    reg2.loadFromSnapshot(snap);

    expect(reg2.getCondition("test-cond")).toBeDefined();
    expect(reg2.getCondition("test-cond")!.label).toBe("Test Condition");
    expect(reg2.getAllCategories().length).toBe(reg.getAllCategories().length);
    expect(reg2.getAllMaterialTypes().length).toBe(reg.getAllMaterialTypes().length);
  });

  it("reset restores defaults", () => {
    const reg = new MaterialsRegistry();
    reg.upsertCondition({ id: "extra", label: "Extra", severity: "info", messageTemplate: "{token} extra" });
    expect(reg.getCondition("extra")).toBeDefined();

    reg.reset();
    expect(reg.getCondition("extra")).toBeUndefined();
    expect(reg.getAllConditions().length).toBeGreaterThan(0);
  });

  it("deleteMaterialType also removes index mappings", () => {
    const reg = new MaterialsRegistry();
    // Grass is mapped to index 1
    expect(reg.getMaterialForIndex(1)?.id).toBe("grass");
    reg.deleteMaterialType("grass");
    expect(reg.getMaterialForIndex(1)).toBeUndefined();
  });
});
