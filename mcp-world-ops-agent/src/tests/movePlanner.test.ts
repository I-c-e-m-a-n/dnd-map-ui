import { describe, it, expect, beforeEach } from "vitest";
import { planPath } from "../jobs/moveStepwise.js";
import { StateMirror } from "../stateMirror.js";

let mirror: StateMirror;

beforeEach(() => {
  mirror = new StateMirror();
  mirror.meta = { w: 20, h: 15, d: 3 };
});

describe("planPath", () => {
  it("returns empty array when already at target", () => {
    const start = { x: 5, y: 5, z: 0 };
    const path = planPath(start, start, mirror, "tok1", false, 500);
    expect(path).toEqual([]);
  });

  it("finds straight-line path on open grid", () => {
    const start = { x: 0, y: 0, z: 0 };
    const target = { x: 5, y: 0, z: 0 };
    const path = planPath(start, target, mirror, "tok1", false, 500);
    expect(path).not.toBeNull();
    expect(path!.length).toBe(5);
    // Each step should be +1 in x
    for (let i = 0; i < path!.length; i++) {
      expect(path![i].x).toBe(i + 1);
      expect(path![i].y).toBe(0);
      expect(path![i].z).toBe(0);
    }
  });

  it("routes around blocked cells", () => {
    // Block cells at x=3, y=0..4 (a vertical wall)
    for (let y = 0; y < 5; y++) {
      mirror.blocked.add(`3,${y},0`);
    }
    // Need to rebuild derived caches
    (mirror as any).rebuildDerivedCaches?.() ?? undefined;

    const start = { x: 0, y: 0, z: 0 };
    const target = { x: 5, y: 0, z: 0 };
    const path = planPath(start, target, mirror, "tok1", false, 500);
    expect(path).not.toBeNull();
    // Path should go around the wall
    expect(path!.length).toBeGreaterThan(5);
    // Should end at target
    expect(path![path!.length - 1]).toEqual({ x: 5, y: 0, z: 0 });
    // Should not pass through any blocked cell
    for (const p of path!) {
      expect(mirror.isBlocked(p.x, p.y, p.z)).toBe(false);
    }
  });

  it("routes around occupied cells", () => {
    // Place another token at (3,0,0)
    mirror.tokens.set("blocker", {
      id: "blocker",
      name: "Blocker",
      color: "#000",
      fly: false,
      pos: { x: 3, y: 0, z: 0 },
    });
    // Rebuild occupied cache
    (mirror as any)._occupiedCells = new Map();
    (mirror as any)._occupiedCells.set("3,0,0", "blocker");

    const start = { x: 0, y: 0, z: 0 };
    const target = { x: 5, y: 0, z: 0 };
    const path = planPath(start, target, mirror, "tok1", false, 500);
    expect(path).not.toBeNull();
    expect(path!.length).toBeGreaterThan(5);
    // Should not pass through (3,0,0)
    for (const p of path!) {
      expect(p.x === 3 && p.y === 0 && p.z === 0).toBe(false);
    }
  });

  it("returns null when no path exists (fully walled)", () => {
    // Surround (0,0,0) completely
    mirror.blocked.add("1,0,0");
    mirror.blocked.add("-1,0,0");
    mirror.blocked.add("0,1,0");
    mirror.blocked.add("0,-1,0");

    const path = planPath({ x: 0, y: 0, z: 0 }, { x: 5, y: 5, z: 0 }, mirror, "tok1", false, 500);
    expect(path).toBeNull();
  });

  it("returns null when target is out of bounds", () => {
    const path = planPath({ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }, mirror, "tok1", false, 500);
    expect(path).toBeNull();
  });

  it("excludes self from occupied check", () => {
    // Place tok1 at start position (it's the token being moved)
    mirror.tokens.set("tok1", {
      id: "tok1",
      name: "Tok1",
      color: "#000",
      fly: false,
      pos: { x: 0, y: 0, z: 0 },
    });
    (mirror as any)._occupiedCells = new Map();
    (mirror as any)._occupiedCells.set("0,0,0", "tok1");

    const path = planPath({ x: 0, y: 0, z: 0 }, { x: 3, y: 0, z: 0 }, mirror, "tok1", false, 500);
    expect(path).not.toBeNull();
    expect(path!.length).toBe(3);
  });

  it("uses 6-neighbor when canFly and target has different z", () => {
    const path = planPath({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 2 }, mirror, "tok1", true, 500);
    expect(path).not.toBeNull();
    expect(path!.length).toBe(2);
    expect(path![0]).toEqual({ x: 0, y: 0, z: 1 });
    expect(path![1]).toEqual({ x: 0, y: 0, z: 2 });
  });

  it("uses 4-neighbor (no dz) when canFly=false", () => {
    const path = planPath({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 2 }, mirror, "tok1", false, 500);
    // Cannot reach z=2 without flying
    expect(path).toBeNull();
  });

  it("respects maxSteps budget", () => {
    // Target is 100 steps away but budget is 10
    const path = planPath({ x: 0, y: 0, z: 0 }, { x: 15, y: 0, z: 0 }, mirror, "tok1", false, 5);
    // BFS won't explore beyond depth 5, so path should be null
    expect(path).toBeNull();
  });

  it("each step is single-cell Manhattan", () => {
    const start = { x: 0, y: 0, z: 0 };
    const target = { x: 5, y: 3, z: 0 };
    const path = planPath(start, target, mirror, "tok1", false, 500);
    expect(path).not.toBeNull();

    let prev = start;
    for (const step of path!) {
      const dx = Math.abs(step.x - prev.x);
      const dy = Math.abs(step.y - prev.y);
      const dz = Math.abs(step.z - prev.z);
      expect(dx + dy + dz).toBe(1);
      prev = step;
    }
  });
});
