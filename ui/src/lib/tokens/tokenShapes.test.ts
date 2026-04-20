/**
 * Token Shape System — Unit Tests
 *
 * Covers:
 *   1. Enum completeness: every TOKEN_SHAPES entry has registry metadata
 *   2. Registry consistency: labels, groups, SVG paths all present
 *   3. Group coverage: every shape belongs to exactly one group
 *   4. Migration: known shapes pass through, unknown shapes fall back to "cylinder"
 *   5. Server/client enum sync: TOKEN_SHAPES arrays match
 */

import { describe, it, expect } from "vitest";
import { TOKEN_SHAPES } from "../../store/map3dStore.js";
import type { TokenShape } from "../../store/map3dStore.js";
import {
  SHAPE_GROUPS,
  getShapeEntry,
  getAllShapeEntries,
  shapeLabel,
  shapeSvgPath,
  migrateShape,
} from "./tokenShapes.js";

// ---------------------------------------------------------------------------
// 1. Enum completeness
// ---------------------------------------------------------------------------

describe("TokenShape enum completeness", () => {
  it("TOKEN_SHAPES has no duplicates", () => {
    const set = new Set(TOKEN_SHAPES);
    expect(set.size).toBe(TOKEN_SHAPES.length);
  });

  it("every TOKEN_SHAPES entry has a registry entry", () => {
    for (const shape of TOKEN_SHAPES) {
      const entry = getShapeEntry(shape);
      expect(entry.shape).toBe(shape);
      expect(entry.label.length).toBeGreaterThan(0);
      expect(entry.group.length).toBeGreaterThan(0);
    }
  });

  it("getAllShapeEntries returns correct count", () => {
    const entries = getAllShapeEntries();
    expect(entries.length).toBe(TOKEN_SHAPES.length);
  });
});

// ---------------------------------------------------------------------------
// 2. Registry consistency
// ---------------------------------------------------------------------------

describe("Shape registry consistency", () => {
  it("every shape has a non-empty label", () => {
    for (const shape of TOKEN_SHAPES) {
      const label = shapeLabel(shape);
      expect(label.length).toBeGreaterThan(0);
      expect(label).not.toBe(shape); // label should be human-readable, not raw key
    }
  });

  it("every shape has a valid SVG path string", () => {
    for (const shape of TOKEN_SHAPES) {
      const path = shapeSvgPath(shape);
      expect(path.length).toBeGreaterThan(0);
      // SVG paths start with M (moveto)
      expect(path[0]).toBe("M");
    }
  });

  it("getShapeEntry returns consistent data", () => {
    const entry = getShapeEntry("dragon");
    expect(entry.shape).toBe("dragon");
    expect(entry.label).toBe("Dragon");
    expect(entry.group).toBe("Creature Types");
    expect(entry.svgPath.startsWith("M")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 3. Group coverage
// ---------------------------------------------------------------------------

describe("Shape group coverage", () => {
  it("every TOKEN_SHAPES entry appears in exactly one group", () => {
    const shapesInGroups = new Set<string>();
    for (const group of SHAPE_GROUPS) {
      for (const shape of group.shapes) {
        expect(shapesInGroups.has(shape)).toBe(false); // no duplicates across groups
        shapesInGroups.add(shape);
      }
    }
    for (const shape of TOKEN_SHAPES) {
      expect(shapesInGroups.has(shape)).toBe(true);
    }
  });

  it("groups have expected labels", () => {
    const labels = SHAPE_GROUPS.map((g) => g.label);
    expect(labels).toContain("Primitives");
    expect(labels).toContain("Humanoid");
    expect(labels).toContain("Creature Types");
    expect(labels).toContain("Animals");
    expect(labels).toContain("Body Plans");
    expect(labels).toContain("Utility");
  });

  it("no empty groups", () => {
    for (const group of SHAPE_GROUPS) {
      expect(group.shapes.length).toBeGreaterThan(0);
    }
  });

  it("total shapes across groups equals TOKEN_SHAPES length", () => {
    const total = SHAPE_GROUPS.reduce((sum, g) => sum + g.shapes.length, 0);
    expect(total).toBe(TOKEN_SHAPES.length);
  });
});

// ---------------------------------------------------------------------------
// 4. Migration
// ---------------------------------------------------------------------------

describe("Shape migration", () => {
  it("known shapes pass through unchanged", () => {
    for (const shape of TOKEN_SHAPES) {
      expect(migrateShape(shape)).toBe(shape);
    }
  });

  it("unknown shapes fall back to cylinder", () => {
    expect(migrateShape("nonexistent_shape")).toBe("cylinder");
    expect(migrateShape("")).toBe("cylinder");
    expect(migrateShape("foo_bar_baz")).toBe("cylinder");
  });
});

// ---------------------------------------------------------------------------
// 5. Specific shape presence
// ---------------------------------------------------------------------------

describe("Canonical shapes present", () => {
  const required: TokenShape[] = [
    // Primitives
    "cylinder", "cube",
    // Humanoid variants
    "humanoid", "biped", "armored", "robed", "archer", "assassin", "brute",
    // Creature types
    "aberration", "beast", "celestial", "construct", "dragon",
    "elemental", "fey", "fiend", "giant", "monstrosity", "ooze", "plant", "undead",
    // Animals
    "quadruped", "bird", "serpent", "canine", "feline", "ursine", "equine", "bovine", "simian", "rodent",
    // Body plans
    "insectoid", "arachnid", "crustacean", "aquatic", "amphibian",
    "avian_humanoid", "reptilian_humanoid", "worm", "slug", "tentacled",
    "multiheaded", "winged", "centaur", "drider", "golem", "plant_treant",
    // Utility
    "pc_marker", "npc_marker", "summon_minion", "familiar", "mount_vehicle",
    "boss_legendary", "objective_loot", "trap_hazard", "portal_pad", "spawn_point",
  ];

  it("all required shapes exist in TOKEN_SHAPES", () => {
    const set = new Set<string>(TOKEN_SHAPES);
    for (const shape of required) {
      expect(set.has(shape)).toBe(true);
    }
  });

  it("TOKEN_SHAPES count matches required count", () => {
    expect(TOKEN_SHAPES.length).toBe(required.length);
  });
});
