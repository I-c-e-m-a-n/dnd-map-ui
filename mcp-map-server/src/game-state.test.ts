import { describe, it, expect, beforeEach } from "vitest";
import {
  GameState,
  cellKey,
  idx,
  encodeU8ToBase64,
  decodeBase64ToU8,
} from "./game-state.js";

// ---------------------------------------------------------------------------
// Fresh 10x10x3 grid for each test
// ---------------------------------------------------------------------------

let gs: GameState;

beforeEach(() => {
  gs = new GameState(10, 10, 3);
});

// ---------------------------------------------------------------------------
// Bounds
// ---------------------------------------------------------------------------

describe("inBounds", () => {
  it("accepts origin", () => {
    expect(gs.inBounds({ x: 0, y: 0, z: 0 })).toBe(true);
  });

  it("accepts max corner", () => {
    expect(gs.inBounds({ x: 9, y: 9, z: 2 })).toBe(true);
  });

  it("rejects negative x", () => {
    expect(gs.inBounds({ x: -1, y: 0, z: 0 })).toBe(false);
  });

  it("rejects x >= width", () => {
    expect(gs.inBounds({ x: 10, y: 0, z: 0 })).toBe(false);
  });

  it("rejects negative z", () => {
    expect(gs.inBounds({ x: 0, y: 0, z: -1 })).toBe(false);
  });

  it("rejects z >= depth", () => {
    expect(gs.inBounds({ x: 0, y: 0, z: 3 })).toBe(false);
  });

  it("rejects fractional coordinates", () => {
    expect(gs.inBounds({ x: 1.5, y: 2, z: 0 })).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Adjacency
// ---------------------------------------------------------------------------

describe("isAdjacent", () => {
  const from = { x: 5, y: 5, z: 0 };

  it("+x is adjacent", () => {
    expect(gs.isAdjacent(from, { x: 6, y: 5, z: 0 })).toBe(true);
  });

  it("-x is adjacent", () => {
    expect(gs.isAdjacent(from, { x: 4, y: 5, z: 0 })).toBe(true);
  });

  it("+y is adjacent", () => {
    expect(gs.isAdjacent(from, { x: 5, y: 6, z: 0 })).toBe(true);
  });

  it("-y is adjacent", () => {
    expect(gs.isAdjacent(from, { x: 5, y: 4, z: 0 })).toBe(true);
  });

  it("+z is adjacent", () => {
    expect(gs.isAdjacent(from, { x: 5, y: 5, z: 1 })).toBe(true);
  });

  it("diagonal is NOT adjacent", () => {
    expect(gs.isAdjacent(from, { x: 6, y: 6, z: 0 })).toBe(false);
  });

  it("same cell is NOT adjacent", () => {
    expect(gs.isAdjacent(from, { x: 5, y: 5, z: 0 })).toBe(false);
  });

  it("two steps is NOT adjacent", () => {
    expect(gs.isAdjacent(from, { x: 7, y: 5, z: 0 })).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Blocked cells
// ---------------------------------------------------------------------------

describe("blocked cells", () => {
  it("createBlock marks a cell blocked", () => {
    gs.createBlock(3, 4, 0);
    expect(gs.isBlocked({ x: 3, y: 4, z: 0 })).toBe(true);
  });

  it("clearBlock unblocks a cell", () => {
    gs.createBlock(3, 4, 0);
    gs.clearBlock(3, 4, 0);
    expect(gs.isBlocked({ x: 3, y: 4, z: 0 })).toBe(false);
  });

  it("createBlock returns false for already-blocked", () => {
    gs.createBlock(1, 1, 0);
    expect(gs.createBlock(1, 1, 0)).toBe(false);
  });

  it("clearBlock returns false for non-blocked", () => {
    expect(gs.clearBlock(9, 9, 2)).toBe(false);
  });

  it("cellKey format", () => {
    expect(cellKey(3, 7, 1)).toBe("3,7,1");
  });
});

// ---------------------------------------------------------------------------
// Spawn
// ---------------------------------------------------------------------------

describe("spawnToken", () => {
  it("spawns at origin by default", () => {
    const r = gs.spawnToken({ name: "Orc", color: "#e74c3c" });
    expect(r.accepted).toBe(true);
    if (r.accepted) {
      expect(r.token).toBeDefined();
      expect(r.token!.pos).toEqual({ x: 0, y: 0, z: 0 });
      expect(r.token!.fly).toBe(false);
    }
  });

  it("spawns at specified position", () => {
    const r = gs.spawnToken({ name: "Bat", color: "#9b59b6", fly: true, at: { x: 3, y: 4, z: 2 } });
    expect(r.accepted).toBe(true);
    if (r.accepted) {
      expect(r.token!.pos).toEqual({ x: 3, y: 4, z: 2 });
      expect(r.token!.fly).toBe(true);
    }
  });

  it("clamps out-of-bounds position", () => {
    const r = gs.spawnToken({ name: "Edge", color: "#fff", at: { x: 100, y: -5, z: 99 } });
    expect(r.accepted).toBe(true);
    if (r.accepted) {
      expect(r.token!.pos).toEqual({ x: 9, y: 0, z: 2 });
    }
  });

  it("rejects spawn on blocked cell", () => {
    gs.createBlock(0, 0, 0);
    const r = gs.spawnToken({ name: "Stuck", color: "#000" });
    expect(r.accepted).toBe(false);
    if (!r.accepted) expect(r.reason).toBe("MOVE_BLOCKED");
  });

  it("rejects spawn on occupied cell", () => {
    gs.spawnToken({ name: "A", color: "#111", at: { x: 2, y: 2, z: 0 } });
    const r = gs.spawnToken({ name: "B", color: "#222", at: { x: 2, y: 2, z: 0 } });
    expect(r.accepted).toBe(false);
    if (!r.accepted) expect(r.reason).toBe("MOVE_OCCUPIED");
  });
});

// ---------------------------------------------------------------------------
// Movement — basic
// ---------------------------------------------------------------------------

describe("moveToken — basic", () => {
  let tokenId: string;

  beforeEach(() => {
    const r = gs.spawnToken({ name: "Hero", color: "#3498db", at: { x: 5, y: 5, z: 0 } });
    tokenId = r.accepted ? r.token!.id : "";
  });

  it("moves +x", () => {
    const r = gs.moveToken(tokenId, { x: 6, y: 5, z: 0 });
    expect(r.accepted).toBe(true);
    expect(gs.tokens.get(tokenId)!.pos).toEqual({ x: 6, y: 5, z: 0 });
  });

  it("moves -y", () => {
    const r = gs.moveToken(tokenId, { x: 5, y: 4, z: 0 });
    expect(r.accepted).toBe(true);
  });

  it("rejects non-existent token", () => {
    const r = gs.moveToken("bogus", { x: 6, y: 5, z: 0 });
    expect(r).toEqual({ accepted: false, reason: "TOKEN_NOT_FOUND" });
  });

  it("rejects out of bounds", () => {
    // Move to edge first
    gs.tokens.get(tokenId)!.pos = { x: 9, y: 5, z: 0 };
    const r = gs.moveToken(tokenId, { x: 10, y: 5, z: 0 });
    expect(r).toEqual({ accepted: false, reason: "MOVE_OUT_OF_BOUNDS" });
  });

  it("rejects non-adjacent (2 cells away)", () => {
    const r = gs.moveToken(tokenId, { x: 7, y: 5, z: 0 });
    expect(r).toEqual({ accepted: false, reason: "MOVE_NOT_ADJACENT" });
  });

  it("rejects diagonal move", () => {
    const r = gs.moveToken(tokenId, { x: 6, y: 6, z: 0 });
    expect(r).toEqual({ accepted: false, reason: "MOVE_NOT_ADJACENT" });
  });
});

// ---------------------------------------------------------------------------
// Movement — Z axis / fly
// ---------------------------------------------------------------------------

describe("moveToken — fly", () => {
  it("non-flying token cannot move +z", () => {
    const r1 = gs.spawnToken({ name: "Walker", color: "#fff", fly: false, at: { x: 3, y: 3, z: 0 } });
    const id = r1.accepted ? r1.token!.id : "";
    const r = gs.moveToken(id, { x: 3, y: 3, z: 1 });
    expect(r).toEqual({ accepted: false, reason: "MOVE_NO_FLY" });
  });

  it("non-flying token cannot move -z", () => {
    const r1 = gs.spawnToken({ name: "Walker", color: "#fff", fly: false, at: { x: 3, y: 3, z: 1 } });
    const id = r1.accepted ? r1.token!.id : "";
    // Manually place at z=1 since spawn clamps
    gs.tokens.get(id)!.pos.z = 1;
    const r = gs.moveToken(id, { x: 3, y: 3, z: 0 });
    expect(r).toEqual({ accepted: false, reason: "MOVE_NO_FLY" });
  });

  it("flying token CAN move +z", () => {
    const r1 = gs.spawnToken({ name: "Eagle", color: "#f1c40f", fly: true, at: { x: 4, y: 4, z: 0 } });
    const id = r1.accepted ? r1.token!.id : "";
    const r = gs.moveToken(id, { x: 4, y: 4, z: 1 });
    expect(r.accepted).toBe(true);
    expect(gs.tokens.get(id)!.pos.z).toBe(1);
  });

  it("flying token CAN move -z", () => {
    const r1 = gs.spawnToken({ name: "Eagle", color: "#f1c40f", fly: true, at: { x: 4, y: 4, z: 2 } });
    const id = r1.accepted ? r1.token!.id : "";
    const r = gs.moveToken(id, { x: 4, y: 4, z: 1 });
    expect(r.accepted).toBe(true);
  });

  it("flying token still obeys bounds", () => {
    const r1 = gs.spawnToken({ name: "Eagle", color: "#f1c40f", fly: true, at: { x: 4, y: 4, z: 2 } });
    const id = r1.accepted ? r1.token!.id : "";
    const r = gs.moveToken(id, { x: 4, y: 4, z: 3 });
    expect(r).toEqual({ accepted: false, reason: "MOVE_OUT_OF_BOUNDS" });
  });
});

// ---------------------------------------------------------------------------
// Movement — collisions
// ---------------------------------------------------------------------------

describe("moveToken — collisions", () => {
  let heroId: string;

  beforeEach(() => {
    const r = gs.spawnToken({ name: "Hero", color: "#3498db", at: { x: 5, y: 5, z: 0 } });
    heroId = r.accepted ? r.token!.id : "";
  });

  it("rejects move into blocked cell", () => {
    gs.createBlock(6, 5, 0);
    const r = gs.moveToken(heroId, { x: 6, y: 5, z: 0 });
    expect(r).toEqual({ accepted: false, reason: "MOVE_BLOCKED" });
  });

  it("rejects move into occupied cell", () => {
    gs.spawnToken({ name: "Goblin", color: "#e74c3c", at: { x: 6, y: 5, z: 0 } });
    const r = gs.moveToken(heroId, { x: 6, y: 5, z: 0 });
    expect(r).toEqual({ accepted: false, reason: "MOVE_OCCUPIED" });
  });

  it("allows move into cell vacated by another token", () => {
    const r2 = gs.spawnToken({ name: "Goblin", color: "#e74c3c", at: { x: 6, y: 5, z: 0 } });
    const gobId = r2.accepted ? r2.token!.id : "";
    // Move goblin away first
    gs.moveToken(gobId, { x: 7, y: 5, z: 0 });
    // Now hero can move in
    const r = gs.moveToken(heroId, { x: 6, y: 5, z: 0 });
    expect(r.accepted).toBe(true);
  });

  it("cleared block allows movement again", () => {
    gs.createBlock(6, 5, 0);
    gs.clearBlock(6, 5, 0);
    const r = gs.moveToken(heroId, { x: 6, y: 5, z: 0 });
    expect(r.accepted).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Snapshot
// ---------------------------------------------------------------------------

describe("snapshot", () => {
  it("returns current state", () => {
    gs.spawnToken({ name: "A", color: "#111", at: { x: 1, y: 1, z: 0 } });
    gs.createBlock(2, 2, 0);
    const snap = gs.snapshot();
    expect(snap.meta).toEqual({ w: 10, h: 10, d: 3 });
    expect(snap.tokens).toHaveLength(1);
    expect(snap.tokens[0].name).toBe("A");
    expect(snap.blocked).toContain("2,2,0");
  });

  it("snapshot is a copy (mutations do not affect it)", () => {
    gs.spawnToken({ name: "A", color: "#111", at: { x: 1, y: 1, z: 0 } });
    const snap = gs.snapshot();
    gs.spawnToken({ name: "B", color: "#222", at: { x: 2, y: 2, z: 0 } });
    expect(snap.tokens).toHaveLength(1);
  });

  it("snapshot includes terrain, fog, obstacles as base64", () => {
    gs.terrain[gs.idx(0, 0, 0)] = 3;
    gs.fog[gs.idx(1, 1, 0)] = 1;
    gs.createObstacle({ x: 2, y: 2, z: 0 }, { w: 1, h: 1, d: 1 }, "wall");
    const snap = gs.snapshot();
    expect(snap.terrainB64).toBeDefined();
    expect(snap.fogB64).toBeDefined();
    expect(snap.obstacles).toHaveLength(1);
    expect(snap.obstacles[0].kind).toBe("wall");
    // Round-trip base64
    const terrainArr = decodeBase64ToU8(snap.terrainB64);
    expect(terrainArr[idx(0, 0, 0, 10, 10)]).toBe(3);
    const fogArr = decodeBase64ToU8(snap.fogB64);
    expect(fogArr[idx(1, 1, 0, 10, 10)]).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// idx helper
// ---------------------------------------------------------------------------

describe("idx helper", () => {
  it("idx(0,0,0) = 0", () => {
    expect(idx(0, 0, 0, 10, 10)).toBe(0);
  });

  it("idx(1,0,0) = 1 (x increments fastest)", () => {
    expect(idx(1, 0, 0, 10, 10)).toBe(1);
  });

  it("idx(0,1,0) = w", () => {
    expect(idx(0, 1, 0, 10, 10)).toBe(10);
  });

  it("idx(0,0,1) = w*h", () => {
    expect(idx(0, 0, 1, 10, 10)).toBe(100);
  });

  it("instance method matches free function", () => {
    expect(gs.idx(3, 4, 2)).toBe(idx(3, 4, 2, 10, 10));
  });
});

// ---------------------------------------------------------------------------
// Base64 encode/decode
// ---------------------------------------------------------------------------

describe("base64 encode/decode", () => {
  it("round-trips a Uint8Array", () => {
    const orig = new Uint8Array([0, 1, 127, 255, 42]);
    const encoded = encodeU8ToBase64(orig);
    const decoded = decodeBase64ToU8(encoded);
    expect(decoded).toEqual(orig);
  });

  it("round-trips empty array", () => {
    const orig = new Uint8Array(0);
    expect(decodeBase64ToU8(encodeU8ToBase64(orig))).toEqual(orig);
  });

  it("round-trips large array", () => {
    const orig = new Uint8Array(1000);
    for (let i = 0; i < 1000; i++) orig[i] = i % 256;
    expect(decodeBase64ToU8(encodeU8ToBase64(orig))).toEqual(orig);
  });
});

// ---------------------------------------------------------------------------
// Terrain painting
// ---------------------------------------------------------------------------

describe("paintTerrainBrush", () => {
  it("paints cells and returns updates", () => {
    const updates = gs.paintTerrainBrush(0, 5, [{ x: 0, y: 0 }, { x: 1, y: 0 }]);
    expect(updates).toHaveLength(2);
    expect(gs.terrain[gs.idx(0, 0, 0)]).toBe(5);
    expect(gs.terrain[gs.idx(1, 0, 0)]).toBe(5);
  });

  it("skips cells already at target type", () => {
    gs.terrain[gs.idx(0, 0, 0)] = 5;
    const updates = gs.paintTerrainBrush(0, 5, [{ x: 0, y: 0 }, { x: 1, y: 0 }]);
    expect(updates).toHaveLength(1); // only (1,0) changed
  });

  it("skips out-of-bounds cells", () => {
    const updates = gs.paintTerrainBrush(0, 3, [{ x: -1, y: 0 }, { x: 99, y: 0 }, { x: 0, y: 0 }]);
    expect(updates).toHaveLength(1);
  });
});

describe("paintTerrainRect", () => {
  it("fills a rectangle", () => {
    const updates = gs.paintTerrainRect(0, 2, 1, 1, 3, 3);
    expect(updates).toHaveLength(9); // 3x3
    for (const u of updates) {
      expect(gs.terrain[gs.idx(u.x, u.y, 0)]).toBe(2);
    }
  });

  it("clamps to map bounds", () => {
    const updates = gs.paintTerrainRect(0, 1, -5, -5, 1, 1);
    expect(updates).toHaveLength(4); // (0,0) to (1,1)
  });

  it("returns empty for out-of-range z", () => {
    expect(gs.paintTerrainRect(99, 1, 0, 0, 1, 1)).toHaveLength(0);
  });
});

describe("paintTerrainFill", () => {
  it("fills contiguous region of same terrain type", () => {
    // Default terrain is 0, paint a few cells to type 3, then fill from (0,0)
    gs.terrain[gs.idx(5, 0, 0)] = 3; // barrier
    const updates = gs.paintTerrainFill(0, 7, 0, 0);
    expect(updates).not.toBeNull();
    // Cell (0,0) should be 7
    expect(gs.terrain[gs.idx(0, 0, 0)]).toBe(7);
    // The barrier at (5,0) should still be 3 (not filled)
    expect(gs.terrain[gs.idx(5, 0, 0)]).toBe(3);
  });

  it("no-ops when seed already matches target", () => {
    const updates = gs.paintTerrainFill(0, 0, 0, 0);
    expect(updates).toHaveLength(0);
  });

  it("returns empty for out-of-bounds seed", () => {
    expect(gs.paintTerrainFill(0, 1, -1, -1)).toHaveLength(0);
  });

  it("returns null when flood fill exceeds budget", () => {
    // Use a large grid where entire z-slice is same terrain
    const bigGs = new GameState(200, 200, 1);
    // All cells are terrain 0 by default; fill from (0,0) with type 5
    // 200*200 = 40_000 > FLOOD_FILL_BUDGET (20_000) → should return null
    const result = bigGs.paintTerrainFill(0, 5, 0, 0);
    expect(result).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Fog painting
// ---------------------------------------------------------------------------

describe("paintFogBrush", () => {
  it("reveals cells", () => {
    const updates = gs.paintFogBrush(0, true, [{ x: 0, y: 0 }, { x: 1, y: 0 }]);
    expect(updates).toHaveLength(2);
    expect(gs.fog[gs.idx(0, 0, 0)]).toBe(1);
  });

  it("hides previously revealed cells", () => {
    gs.fog[gs.idx(0, 0, 0)] = 1;
    const updates = gs.paintFogBrush(0, false, [{ x: 0, y: 0 }]);
    expect(updates).toHaveLength(1);
    expect(gs.fog[gs.idx(0, 0, 0)]).toBe(0);
  });

  it("skips already-matching cells", () => {
    gs.fog[gs.idx(0, 0, 0)] = 1;
    const updates = gs.paintFogBrush(0, true, [{ x: 0, y: 0 }]);
    expect(updates).toHaveLength(0);
  });
});

describe("paintFogRect", () => {
  it("reveals a rectangle", () => {
    const updates = gs.paintFogRect(0, true, 0, 0, 2, 2);
    expect(updates).toHaveLength(9); // 3x3
    for (const u of updates) {
      expect(u.visible).toBe(true);
    }
  });

  it("hides a rectangle", () => {
    // Reveal all first
    gs.fog.fill(1);
    const updates = gs.paintFogRect(0, false, 0, 0, 1, 1);
    expect(updates).toHaveLength(4);
    for (const u of updates) {
      expect(u.visible).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// Obstacle CRUD + occupancy cache
// ---------------------------------------------------------------------------

describe("obstacles", () => {
  it("creates obstacle and blocks cells", () => {
    const r = gs.createObstacle({ x: 2, y: 2, z: 0 }, { w: 2, h: 2, d: 1 }, "wall");
    expect(r.accepted).toBe(true);
    if (r.accepted) {
      expect(r.obstacle).toBeDefined();
      expect(r.obstacle!.kind).toBe("wall");
    }
    // All 4 cells should be blocked
    expect(gs.isBlocked({ x: 2, y: 2, z: 0 })).toBe(true);
    expect(gs.isBlocked({ x: 3, y: 3, z: 0 })).toBe(true);
    expect(gs.isBlocked({ x: 4, y: 2, z: 0 })).toBe(false); // outside
  });

  it("rejects out-of-bounds obstacle", () => {
    const r = gs.createObstacle({ x: 9, y: 9, z: 0 }, { w: 2, h: 2, d: 1 }, "wall");
    expect(r.accepted).toBe(false);
    if (!r.accepted) expect(r.reason).toBe("OBSTACLE_OUT_OF_BOUNDS");
  });

  it("updates obstacle position", () => {
    const r1 = gs.createObstacle({ x: 0, y: 0, z: 0 }, { w: 1, h: 1, d: 1 }, "rock");
    const obsId = r1.accepted ? r1.obstacle!.id : "";
    expect(gs.isBlocked({ x: 0, y: 0, z: 0 })).toBe(true);

    const r2 = gs.updateObstacle(obsId, { pos: { x: 5, y: 5, z: 0 } });
    expect(r2.accepted).toBe(true);
    expect(gs.isBlocked({ x: 0, y: 0, z: 0 })).toBe(false);
    expect(gs.isBlocked({ x: 5, y: 5, z: 0 })).toBe(true);
  });

  it("rejects update of non-existent obstacle", () => {
    const r = gs.updateObstacle("nope", { kind: "tree" });
    expect(r).toEqual({ accepted: false, reason: "OBSTACLE_NOT_FOUND" });
  });

  it("rejects update that moves obstacle out of bounds", () => {
    const r1 = gs.createObstacle({ x: 0, y: 0, z: 0 }, { w: 2, h: 2, d: 1 }, "rock");
    const obsId = r1.accepted ? r1.obstacle!.id : "";
    const r2 = gs.updateObstacle(obsId, { pos: { x: 9, y: 9, z: 0 } });
    expect(r2.accepted).toBe(false);
    if (!r2.accepted) expect(r2.reason).toBe("OBSTACLE_OUT_OF_BOUNDS");
  });

  it("deletes obstacle and unblocks cells", () => {
    const r1 = gs.createObstacle({ x: 3, y: 3, z: 0 }, { w: 1, h: 1, d: 1 }, "pillar");
    const obsId = r1.accepted ? r1.obstacle!.id : "";
    expect(gs.isBlocked({ x: 3, y: 3, z: 0 })).toBe(true);

    const r2 = gs.deleteObstacle(obsId);
    expect(r2.accepted).toBe(true);
    expect(gs.isBlocked({ x: 3, y: 3, z: 0 })).toBe(false);
  });

  it("rejects delete of non-existent obstacle", () => {
    expect(gs.deleteObstacle("nope")).toEqual({ accepted: false, reason: "OBSTACLE_NOT_FOUND" });
  });

  it("obstacleHeightAt returns max d of overlapping obstacles", () => {
    gs.createObstacle({ x: 0, y: 0, z: 0 }, { w: 2, h: 2, d: 2 }, "tall");
    gs.createObstacle({ x: 1, y: 1, z: 0 }, { w: 2, h: 2, d: 3 }, "taller");
    // (1,1,0) overlaps both; max d = 3
    expect(gs.obstacleHeightAt({ x: 1, y: 1, z: 0 })).toBe(3);
    // (0,0,0) overlaps only first; d = 2
    expect(gs.obstacleHeightAt({ x: 0, y: 0, z: 0 })).toBe(2);
    // (5,5,0) overlaps none; d = 0
    expect(gs.obstacleHeightAt({ x: 5, y: 5, z: 0 })).toBe(0);
  });

  it("isBlocked detects both legacy blocks and obstacle cells", () => {
    gs.createBlock(0, 0, 0);
    gs.createObstacle({ x: 1, y: 0, z: 0 }, { w: 1, h: 1, d: 1 }, "crate");
    expect(gs.isBlocked({ x: 0, y: 0, z: 0 })).toBe(true); // legacy
    expect(gs.isBlocked({ x: 1, y: 0, z: 0 })).toBe(true); // obstacle
    expect(gs.isBlocked({ x: 2, y: 0, z: 0 })).toBe(false); // neither
  });
});

// ---------------------------------------------------------------------------
// Directional movement + jump
// ---------------------------------------------------------------------------

describe("moveTokenDir", () => {
  let tokenId: string;

  beforeEach(() => {
    const r = gs.spawnToken({ name: "Jumper", color: "#00f", at: { x: 5, y: 5, z: 0 } });
    tokenId = r.accepted ? r.token!.id : "";
  });

  it("normal move +x (no obstacle)", () => {
    const r = gs.moveTokenDir(tokenId, { dx: 1, dy: 0, dz: 0 });
    expect(r.accepted).toBe(true);
    if (r.accepted) {
      expect(r.to).toEqual({ x: 6, y: 5, z: 0 });
      expect(r.jumped).toBe(false);
    }
  });

  it("normal move -y", () => {
    const r = gs.moveTokenDir(tokenId, { dx: 0, dy: -1, dz: 0 });
    expect(r.accepted).toBe(true);
    if (r.accepted) {
      expect(r.to).toEqual({ x: 5, y: 4, z: 0 });
      expect(r.jumped).toBe(false);
    }
  });

  it("rejects non-manhattan direction", () => {
    const r = gs.moveTokenDir(tokenId, { dx: 1, dy: 1, dz: 0 });
    expect(r.accepted).toBe(false);
    if (!r.accepted) expect(r.reason).toBe("MOVE_NOT_ADJACENT");
  });

  it("rejects zero direction", () => {
    const r = gs.moveTokenDir(tokenId, { dx: 0, dy: 0, dz: 0 });
    expect(r.accepted).toBe(false);
  });

  it("rejects non-existent token", () => {
    const r = gs.moveTokenDir("nope", { dx: 1, dy: 0, dz: 0 });
    expect(r).toEqual({ accepted: false, reason: "TOKEN_NOT_FOUND" });
  });

  it("rejects out-of-bounds move", () => {
    gs.tokens.get(tokenId)!.pos = { x: 9, y: 5, z: 0 };
    const r = gs.moveTokenDir(tokenId, { dx: 1, dy: 0, dz: 0 });
    expect(r).toEqual({ accepted: false, reason: "MOVE_OUT_OF_BOUNDS" });
  });

  it("rejects z-move for non-flying token", () => {
    const r = gs.moveTokenDir(tokenId, { dx: 0, dy: 0, dz: 1 });
    expect(r).toEqual({ accepted: false, reason: "MOVE_NO_FLY" });
  });

  it("allows z-move for flying token", () => {
    gs.tokens.get(tokenId)!.fly = true;
    const r = gs.moveTokenDir(tokenId, { dx: 0, dy: 0, dz: 1 });
    expect(r.accepted).toBe(true);
    if (r.accepted) {
      expect(r.to).toEqual({ x: 5, y: 5, z: 1 });
    }
  });

  it("rejects move into occupied cell (no jump over tokens)", () => {
    gs.spawnToken({ name: "Blocker", color: "#f00", at: { x: 6, y: 5, z: 0 } });
    const r = gs.moveTokenDir(tokenId, { dx: 1, dy: 0, dz: 0 });
    expect(r).toEqual({ accepted: false, reason: "MOVE_OCCUPIED" });
  });

  describe("jump mechanics", () => {
    beforeEach(() => {
      // Place a 1-cell-high obstacle at (6,5,0)
      gs.createObstacle({ x: 6, y: 5, z: 0 }, { w: 1, h: 1, d: 1 }, "low_wall");
    });

    it("jumps over obstacle with sufficient jumpHeight (5ft for 1-cell)", () => {
      const r = gs.moveTokenDir(tokenId, { dx: 1, dy: 0, dz: 0 }, 5);
      expect(r.accepted).toBe(true);
      if (r.accepted) {
        expect(r.to).toEqual({ x: 7, y: 5, z: 0 });
        expect(r.jumped).toBe(true);
      }
    });

    it("rejects jump with insufficient jumpHeight", () => {
      const r = gs.moveTokenDir(tokenId, { dx: 1, dy: 0, dz: 0 }, 4);
      expect(r).toEqual({ accepted: false, reason: "MOVE_JUMP_TOO_LOW" });
    });

    it("rejects jump with zero jumpHeight (default)", () => {
      const r = gs.moveTokenDir(tokenId, { dx: 1, dy: 0, dz: 0 });
      expect(r).toEqual({ accepted: false, reason: "MOVE_JUMP_TOO_LOW" });
    });

    it("rejects jump when landing cell is blocked", () => {
      gs.createObstacle({ x: 7, y: 5, z: 0 }, { w: 1, h: 1, d: 1 }, "second_wall");
      const r = gs.moveTokenDir(tokenId, { dx: 1, dy: 0, dz: 0 }, 10);
      expect(r).toEqual({ accepted: false, reason: "MOVE_LANDING_BLOCKED" });
    });

    it("rejects jump when landing cell is occupied by token", () => {
      gs.spawnToken({ name: "Camper", color: "#0f0", at: { x: 7, y: 5, z: 0 } });
      const r = gs.moveTokenDir(tokenId, { dx: 1, dy: 0, dz: 0 }, 10);
      expect(r).toEqual({ accepted: false, reason: "MOVE_LANDING_BLOCKED" });
    });

    it("rejects jump when landing cell is out of bounds", () => {
      // Move token to x=8, obstacle at x=9, landing at x=10 (out of bounds)
      gs.tokens.get(tokenId)!.pos = { x: 8, y: 5, z: 0 };
      gs.createObstacle({ x: 9, y: 5, z: 0 }, { w: 1, h: 1, d: 1 }, "edge_wall");
      const r = gs.moveTokenDir(tokenId, { dx: 1, dy: 0, dz: 0 }, 10);
      expect(r).toEqual({ accepted: false, reason: "MOVE_OUT_OF_BOUNDS" });
    });

    it("jumps over 2-cell-high obstacle with 10ft jumpHeight", () => {
      // Replace the 1-cell obstacle with a 2-cell
      for (const [id] of gs.obstacles) gs.obstacles.delete(id);
      gs.createObstacle({ x: 6, y: 5, z: 0 }, { w: 1, h: 1, d: 2 }, "tall_wall");
      const r = gs.moveTokenDir(tokenId, { dx: 1, dy: 0, dz: 0 }, 10);
      expect(r.accepted).toBe(true);
      if (r.accepted) expect(r.jumped).toBe(true);
    });

    it("fails to jump 2-cell obstacle with only 5ft jumpHeight", () => {
      for (const [id] of gs.obstacles) gs.obstacles.delete(id);
      gs.createObstacle({ x: 6, y: 5, z: 0 }, { w: 1, h: 1, d: 2 }, "tall_wall");
      const r = gs.moveTokenDir(tokenId, { dx: 1, dy: 0, dz: 0 }, 5);
      expect(r).toEqual({ accepted: false, reason: "MOVE_JUMP_TOO_LOW" });
    });
  });
});

// ---------------------------------------------------------------------------
// Map resize
// ---------------------------------------------------------------------------

describe("resizeMap", () => {
  it("expands map (origin anchor)", () => {
    gs.terrain[gs.idx(0, 0, 0)] = 5;
    gs.fog[gs.idx(0, 0, 0)] = 1;
    const ok = gs.resizeMap(20, 20, 3, "origin", "expand_with_default", 0);
    expect(ok).toBe(true);
    expect(gs.meta).toEqual({ w: 20, h: 20, d: 3 });
    expect(gs.terrain[gs.idx(0, 0, 0)]).toBe(5);
    expect(gs.fog[gs.idx(0, 0, 0)]).toBe(1);
    expect(gs.volume()).toBe(20 * 20 * 3);
  });

  it("shrinks map (origin anchor, crops terrain/fog)", () => {
    gs.terrain[gs.idx(9, 9, 0)] = 3;
    const ok = gs.resizeMap(5, 5, 1, "origin", "crop");
    expect(ok).toBe(true);
    expect(gs.meta).toEqual({ w: 5, h: 5, d: 1 });
    // (9,9,0) no longer exists
    expect(gs.volume()).toBe(25);
  });

  it("clamps tokens into new bounds on shrink", () => {
    gs.spawnToken({ name: "Far", color: "#000", at: { x: 9, y: 9, z: 2 } });
    gs.resizeMap(5, 5, 1, "origin", "crop");
    const t = [...gs.tokens.values()][0];
    expect(t.pos.x).toBeLessThan(5);
    expect(t.pos.y).toBeLessThan(5);
    expect(t.pos.z).toBe(0);
  });

  it("removes obstacles that no longer fit after shrink", () => {
    gs.createObstacle({ x: 8, y: 8, z: 0 }, { w: 2, h: 2, d: 1 }, "big");
    gs.resizeMap(5, 5, 1, "origin", "crop");
    expect(gs.obstacles.size).toBe(0);
  });

  it("preserves obstacles that fit after shrink", () => {
    gs.createObstacle({ x: 1, y: 1, z: 0 }, { w: 1, h: 1, d: 1 }, "small");
    gs.resizeMap(5, 5, 1, "origin", "crop");
    expect(gs.obstacles.size).toBe(1);
  });

  it("center anchor offsets old data", () => {
    gs.terrain[gs.idx(5, 5, 0)] = 9;
    const ok = gs.resizeMap(20, 20, 3, "center", "expand_with_default");
    expect(ok).toBe(true);
    // offset = floor((20-10)/2) = 5 in each axis
    expect(gs.terrain[gs.idx(10, 10, 0)]).toBe(9);
  });

  it("rejects resize exceeding MAX_MAP_VOLUME", () => {
    const ok = gs.resizeMap(501, 501, 501, "origin", "crop");
    expect(ok).toBe(false);
    expect(gs.meta).toEqual({ w: 10, h: 10, d: 3 }); // unchanged
  });

  it("rejects resize with zero or negative dimensions", () => {
    expect(gs.resizeMap(0, 10, 1, "origin", "crop")).toBe(false);
    expect(gs.resizeMap(10, -1, 1, "origin", "crop")).toBe(false);
  });

  it("rebuilds legacy blocked set with offset (center)", () => {
    gs.createBlock(0, 0, 0);
    gs.resizeMap(20, 20, 3, "center", "expand_with_default");
    // With offset 5, the block at (0,0,0) should now be at (5,5,0)
    expect(gs.blocked.has(cellKey(5, 5, 0))).toBe(true);
    expect(gs.blocked.has(cellKey(0, 0, 0))).toBe(false);
  });

  it("fills new cells with defaultTerrain", () => {
    const ok = gs.resizeMap(15, 15, 3, "origin", "expand_with_default", 2);
    expect(ok).toBe(true);
    // New cell (12,12,0) should have terrain 2
    expect(gs.terrain[gs.idx(12, 12, 0)]).toBe(2);
    // Old cell (0,0,0) should still be 0 (copied from old)
    expect(gs.terrain[gs.idx(0, 0, 0)]).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Chunked snapshot format (Phase 2)
// ---------------------------------------------------------------------------

describe("chunked snapshot", () => {
  it("small map snapshot uses dense base64 (backward compatible)", () => {
    // 10x10x3 = 300 cells, well below DENSE_VOLUME_LIMIT
    gs.terrain[gs.idx(3, 3, 0)] = 7;
    gs.fog[gs.idx(5, 5, 1)] = 1;
    const snap = gs.snapshot();
    expect(snap.terrainB64.length).toBeGreaterThan(0);
    expect(snap.fogB64.length).toBeGreaterThan(0);
    expect(snap.chunkMeta).toBeUndefined();
    expect(snap.terrainChunks).toBeUndefined();
    expect(snap.fogChunks).toBeUndefined();
    // Round-trip dense
    const terrainArr = decodeBase64ToU8(snap.terrainB64);
    expect(terrainArr[idx(3, 3, 0, 10, 10)]).toBe(7);
  });

  it("large map snapshot uses chunked format", () => {
    // Create a map above DENSE_VOLUME_LIMIT (200*200*17 = 680K > 640K)
    const big = new GameState(200, 200, 17);
    big.setTerrain(50, 50, 0, 3);
    big.setTerrain(100, 100, 8, 5);
    big.setFog(10, 10, 0, 1);
    const snap = big.snapshot();
    // Should have chunked fields
    expect(snap.chunkMeta).toBeDefined();
    expect(snap.terrainChunks).toBeDefined();
    expect(snap.fogChunks).toBeDefined();
    expect(snap.terrainChunks!.length).toBeGreaterThan(0);
    expect(snap.fogChunks!.length).toBeGreaterThan(0);
    // Dense fields should be empty strings
    expect(snap.terrainB64).toBe("");
    expect(snap.fogB64).toBe("");
    // Each chunk entry has required fields
    for (const tc of snap.terrainChunks!) {
      expect(typeof tc.cx).toBe("number");
      expect(typeof tc.cy).toBe("number");
      expect(typeof tc.cz).toBe("number");
      expect(typeof tc.enc).toBe("string");
      expect(typeof tc.b64).toBe("string");
      expect(tc.b64.length).toBeGreaterThan(0);
    }
  });

  it("chunked snapshot round-trips through loadFromSnapshot", () => {
    const big = new GameState(200, 200, 17);
    // Paint some terrain
    for (let x = 0; x < 50; x++) {
      for (let y = 0; y < 50; y++) {
        big.setTerrain(x, y, 0, ((x + y) % 5) + 1);
      }
    }
    // A cliff
    for (let z = 1; z < 8; z++) {
      big.setTerrain(100, 100, z, 3);
    }
    // Reveal some fog
    for (let x = 10; x < 30; x++) {
      for (let y = 10; y < 30; y++) {
        big.setFog(x, y, 0, 1);
      }
    }
    // Add tokens and obstacles
    big.spawnToken({ name: "A", color: "#f00", at: { x: 5, y: 5, z: 0 } });
    big.createObstacle({ x: 20, y: 20, z: 0 }, { w: 2, h: 2, d: 1 }, "wall");
    big.createBlock(30, 30, 0);

    const snap = big.snapshot();
    expect(snap.chunkMeta).toBeDefined();

    // Load into a fresh GameState
    const big2 = new GameState(1, 1, 1); // will be overwritten
    big2.loadFromSnapshot(snap);

    // Verify dimensions
    expect(big2.meta).toEqual({ w: 200, h: 200, d: 17 });

    // Verify terrain data (use accessors — large map uses sparse backing)
    for (let x = 0; x < 50; x++) {
      for (let y = 0; y < 50; y++) {
        expect(big2.getTerrain(x, y, 0)).toBe(((x + y) % 5) + 1);
      }
    }
    expect(big2.getTerrain(100, 100, 4)).toBe(3);
    expect(big2.getTerrain(150, 150, 0)).toBe(0); // unpainted

    // Verify fog
    expect(big2.getFog(15, 15, 0)).toBe(1);
    expect(big2.getFog(0, 0, 0)).toBe(0);

    // Verify tokens
    expect(big2.tokens.size).toBe(1);
    const token = [...big2.tokens.values()][0];
    expect(token.name).toBe("A");

    // Verify obstacles
    expect(big2.obstacles.size).toBe(1);

    // Verify blocks
    expect(big2.blocked.has("30,30,0")).toBe(true);
  });

  it("dense snapshot still loads correctly (backward compatibility)", () => {
    // Simulate an old-format dense snapshot being loaded into a large GameState
    gs.terrain[gs.idx(1, 1, 0)] = 8;
    gs.fog[gs.idx(2, 2, 0)] = 1;
    gs.spawnToken({ name: "B", color: "#0f0", at: { x: 3, y: 3, z: 0 } });
    const denseSnap = gs.snapshot();
    // Verify it's dense format
    expect(denseSnap.terrainB64.length).toBeGreaterThan(0);
    expect(denseSnap.chunkMeta).toBeUndefined();

    // Load into fresh state
    const gs2 = new GameState(1, 1, 1);
    gs2.loadFromSnapshot(denseSnap);
    expect(gs2.meta).toEqual({ w: 10, h: 10, d: 3 });
    expect(gs2.terrain[gs2.idx(1, 1, 0)]).toBe(8);
    expect(gs2.fog[gs2.idx(2, 2, 0)]).toBe(1);
    expect(gs2.tokens.size).toBe(1);
  });

  it("chunked encoding is significantly smaller than raw for sparse maps", () => {
    const big = new GameState(200, 200, 17);
    // Only paint a small region (99% empty)
    for (let x = 0; x < 10; x++) {
      for (let y = 0; y < 10; y++) {
        big.setTerrain(x, y, 0, 3);
      }
    }
    const snap = big.snapshot();
    // Calculate total chunk payload size
    let chunkBytes = 0;
    for (const tc of snap.terrainChunks!) {
      chunkBytes += tc.b64.length;
    }
    // Raw would be 200*200*17 = 680,000 bytes
    // Chunked should be much smaller since most chunks are empty (not stored)
    const rawSize = 200 * 200 * 17;
    expect(chunkBytes).toBeLessThan(rawSize / 10); // at least 10x compression
  });
});

// ---------------------------------------------------------------------------
// Performance stats
// ---------------------------------------------------------------------------

describe("perfStats", () => {
  it("reports correct stats for empty map", () => {
    const stats = gs.perfStats();
    expect(stats.mapDims).toEqual({ w: 10, h: 10, d: 3 });
    expect(stats.totalVolume).toBe(300);
    expect(stats.terrainNonZeroCount).toBe(0);
    expect(stats.fogRevealedCount).toBe(0);
    expect(stats.terrainSparsity).toBe(1);
    expect(stats.fogSparsity).toBe(1);
    expect(stats.isChunkedThreshold).toBe(false);
  });

  it("reports non-zero counts after painting", () => {
    gs.terrain[gs.idx(0, 0, 0)] = 5;
    gs.fog[gs.idx(0, 0, 0)] = 1;
    gs.fog[gs.idx(1, 0, 0)] = 1;
    const stats = gs.perfStats();
    expect(stats.terrainNonZeroCount).toBe(1);
    expect(stats.fogRevealedCount).toBe(2);
    expect(stats.terrainSparsity).toBeCloseTo(299 / 300, 4);
  });

  it("detects chunked threshold for large maps", () => {
    const big = new GameState(200, 200, 16);
    const stats = big.perfStats();
    expect(stats.isChunkedThreshold).toBe(false); // 640K = DENSE_VOLUME_LIMIT, not above
  });

  it("detects chunked threshold for maps above limit", () => {
    const big = new GameState(200, 200, 17);
    const stats = big.perfStats();
    expect(stats.isChunkedThreshold).toBe(true); // 680K > 640K
  });
});

// ---------------------------------------------------------------------------
// Sparse runtime backing (dual-mode GameState)
// ---------------------------------------------------------------------------

describe("sparse runtime backing", () => {
  it("small maps use dense backing (isSparse = false)", () => {
    const small = new GameState(10, 10, 3);
    expect(small.isSparse).toBe(false);
    expect(small.terrain.length).toBe(300);
    expect(small.fog.length).toBe(300);
  });

  it("large maps use sparse backing (isSparse = true)", () => {
    const big = new GameState(200, 200, 17);
    expect(big.isSparse).toBe(true);
    // Dense sentinel arrays are empty
    expect(big.terrain.length).toBe(0);
    expect(big.fog.length).toBe(0);
  });

  it("voxel accessors work on sparse maps", () => {
    const big = new GameState(200, 200, 17);
    expect(big.getTerrain(50, 50, 0)).toBe(0);
    big.setTerrain(50, 50, 0, 7);
    expect(big.getTerrain(50, 50, 0)).toBe(7);
    // Other cells remain default
    expect(big.getTerrain(51, 51, 0)).toBe(0);
  });

  it("fog accessors work on sparse maps", () => {
    const big = new GameState(200, 200, 17);
    expect(big.getFog(10, 10, 0)).toBe(0);
    big.setFog(10, 10, 0, 1);
    expect(big.getFog(10, 10, 0)).toBe(1);
    expect(big.getFog(11, 11, 0)).toBe(0);
  });

  it("paintTerrainBrush works on sparse maps", () => {
    const big = new GameState(200, 200, 17);
    const updates = big.paintTerrainBrush(0, 3, [
      { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 },
    ]);
    expect(updates.length).toBe(3);
    expect(big.getTerrain(0, 0, 0)).toBe(3);
    expect(big.getTerrain(1, 0, 0)).toBe(3);
    expect(big.getTerrain(2, 0, 0)).toBe(3);
    expect(big.getTerrain(3, 0, 0)).toBe(0); // untouched
  });

  it("paintTerrainRect works on sparse maps", () => {
    const big = new GameState(200, 200, 17);
    const updates = big.paintTerrainRect(0, 5, 10, 10, 14, 14);
    expect(updates.length).toBe(25); // 5x5 rect
    for (let x = 10; x <= 14; x++) {
      for (let y = 10; y <= 14; y++) {
        expect(big.getTerrain(x, y, 0)).toBe(5);
      }
    }
  });

  it("paintTerrainFill works on sparse maps", () => {
    const big = new GameState(200, 200, 17);
    // Paint a 3x3 region first
    for (let x = 0; x < 3; x++) {
      for (let y = 0; y < 3; y++) {
        big.setTerrain(x, y, 0, 2);
      }
    }
    // Flood fill from (1,1) with type 8 — should replace all connected type-2 cells
    const updates = big.paintTerrainFill(0, 8, 1, 1);
    expect(updates).not.toBeNull();
    expect(updates!.length).toBe(9);
    expect(big.getTerrain(0, 0, 0)).toBe(8);
    expect(big.getTerrain(2, 2, 0)).toBe(8);
    expect(big.getTerrain(3, 3, 0)).toBe(0); // outside fill region
  });

  it("paintFogBrush works on sparse maps", () => {
    const big = new GameState(200, 200, 17);
    const updates = big.paintFogBrush(0, true, [{ x: 5, y: 5 }, { x: 6, y: 6 }]);
    expect(updates.length).toBe(2);
    expect(big.getFog(5, 5, 0)).toBe(1);
    expect(big.getFog(6, 6, 0)).toBe(1);
    expect(big.getFog(7, 7, 0)).toBe(0);
  });

  it("paintFogRect works on sparse maps", () => {
    const big = new GameState(200, 200, 17);
    const updates = big.paintFogRect(0, true, 0, 0, 4, 4);
    expect(updates.length).toBe(25);
    expect(big.getFog(2, 2, 0)).toBe(1);
    expect(big.getFog(5, 5, 0)).toBe(0);
  });

  it("obstacles and blockedCells work on sparse maps", () => {
    const big = new GameState(200, 200, 17);
    big.createObstacle({ x: 50, y: 50, z: 0 }, { w: 3, h: 3, d: 2 }, "wall");
    expect(big.getBlockedCell(50, 50, 0)).toBe(1);
    expect(big.getBlockedCell(52, 52, 1)).toBe(1);
    expect(big.getBlockedCell(53, 53, 0)).toBe(0); // outside obstacle
    expect(big.isBlocked({ x: 51, y: 51, z: 0 })).toBe(true);
    expect(big.isBlocked({ x: 60, y: 60, z: 0 })).toBe(false);
  });

  it("isTerrainStacked works on sparse maps", () => {
    const big = new GameState(200, 200, 17);
    big.setTerrain(10, 10, 0, 4);
    big.setTerrain(10, 10, 1, 4);
    expect(big.isTerrainStacked({ x: 10, y: 10, z: 0 })).toBe(true);
    expect(big.isTerrainStacked({ x: 10, y: 10, z: 1 })).toBe(false); // z+1=2 is 0
  });

  it("terrainStackHeight works on sparse maps", () => {
    const big = new GameState(200, 200, 17);
    big.setTerrain(5, 5, 0, 2);
    big.setTerrain(5, 5, 1, 2);
    big.setTerrain(5, 5, 2, 2);
    expect(big.terrainStackHeight(5, 5, 0)).toBe(2); // layers at z=0→1, z=1→2
  });

  it("reset clears sparse backing", () => {
    const big = new GameState(200, 200, 17);
    big.setTerrain(50, 50, 0, 3);
    big.setFog(10, 10, 0, 1);
    big.spawnToken({ name: "T", color: "#f00", at: { x: 0, y: 0, z: 0 } });
    big.reset();
    expect(big.isSparse).toBe(true);
    expect(big.getTerrain(50, 50, 0)).toBe(0);
    expect(big.getFog(10, 10, 0)).toBe(0);
    expect(big.tokens.size).toBe(0);
  });

  it("perfStats reports sparse memory correctly", () => {
    const big = new GameState(200, 200, 17);
    big.setTerrain(0, 0, 0, 1);
    const stats = big.perfStats();
    expect(stats.isChunkedThreshold).toBe(true);
    expect(stats.terrainNonZeroCount).toBe(1);
    // Sparse terrain should use much less memory than dense (680K)
    expect(stats.terrainBytes).toBeLessThan(200 * 200 * 17);
  });

  it("resizeMap from dense to sparse works", () => {
    const small = new GameState(10, 10, 3);
    expect(small.isSparse).toBe(false);
    small.setTerrain(5, 5, 0, 9);
    // Resize to above threshold
    const ok = small.resizeMap(200, 200, 17, "origin", "crop");
    expect(ok).toBe(true);
    expect(small.isSparse).toBe(true);
    expect(small.getTerrain(5, 5, 0)).toBe(9); // data preserved
    expect(small.getTerrain(100, 100, 0)).toBe(0); // new area
  });

  it("resizeMap from sparse to dense works", () => {
    const big = new GameState(200, 200, 17);
    expect(big.isSparse).toBe(true);
    big.setTerrain(3, 3, 0, 4);
    // Resize to below threshold
    const ok = big.resizeMap(10, 10, 3, "origin", "crop");
    expect(ok).toBe(true);
    expect(big.isSparse).toBe(false);
    expect(big.terrain.length).toBe(300);
    expect(big.getTerrain(3, 3, 0)).toBe(4); // data preserved
  });
});

// ---------------------------------------------------------------------------
// Constructor safety limits
// ---------------------------------------------------------------------------

describe("constructor safety limits", () => {
  it("rejects zero dimensions", () => {
    expect(() => new GameState(0, 10, 3)).toThrow(RangeError);
    expect(() => new GameState(10, 0, 3)).toThrow(RangeError);
    expect(() => new GameState(10, 10, 0)).toThrow(RangeError);
  });

  it("rejects negative dimensions", () => {
    expect(() => new GameState(-1, 10, 3)).toThrow(RangeError);
  });

  it("rejects axis exceeding MAX_MAP_AXIS (2000)", () => {
    expect(() => new GameState(2001, 1, 1)).toThrow(RangeError);
    expect(() => new GameState(1, 2001, 1)).toThrow(RangeError);
    expect(() => new GameState(1, 1, 2001)).toThrow(RangeError);
  });

  it("rejects volume exceeding MAX_MAP_VOLUME", () => {
    expect(() => new GameState(501, 501, 501)).toThrow(RangeError);
  });

  it("allows maximum valid dimensions (500x500x500)", () => {
    // Should not throw — uses sparse backing
    const big = new GameState(500, 500, 500);
    expect(big.isSparse).toBe(true);
    expect(big.meta).toEqual({ w: 500, h: 500, d: 500 });
  });

  it("resizeMap rejects axis exceeding MAX_MAP_AXIS", () => {
    const ok = gs.resizeMap(2001, 10, 3, "origin", "crop");
    expect(ok).toBe(false);
    expect(gs.meta.w).toBe(10); // unchanged
  });
});

// ---------------------------------------------------------------------------
// Phase 6b: Encoding cache dedup
// ---------------------------------------------------------------------------

describe("encoding cache dedup", () => {
  // DENSE_VOLUME_LIMIT = 200*200*16 = 640K. Use 200x200x17 = 680K to trigger chunked.
  const BW = 200, BH = 200, BD = 17;

  it("snapshot() produces identical chunked output on consecutive calls (cache hit)", () => {
    const big = new GameState(BW, BH, BD);
    big.setTerrain(5, 5, 0, 3);
    big.setTerrain(50, 50, 3, 7);
    big.setFog(10, 10, 0, 1);

    const snap1 = big.snapshot();
    const snap2 = big.snapshot();

    // Both should have identical chunked data
    expect(snap1.terrainChunks).toBeDefined();
    expect(snap2.terrainChunks).toBeDefined();
    expect(snap1.terrainChunks!.length).toBe(snap2.terrainChunks!.length);
    for (let i = 0; i < snap1.terrainChunks!.length; i++) {
      expect(snap1.terrainChunks![i].b64).toBe(snap2.terrainChunks![i].b64);
      expect(snap1.terrainChunks![i].enc).toBe(snap2.terrainChunks![i].enc);
    }
  });

  it("cache invalidated on loadFromSnapshot", () => {
    const big = new GameState(BW, BH, BD);
    big.setTerrain(5, 5, 0, 3);
    const snap1 = big.snapshot();

    // Load different data
    big.loadFromSnapshot({
      meta: { w: BW, h: BH, d: BD },
      tokens: [],
      blocked: [],
      chunkMeta: snap1.chunkMeta,
      terrainChunks: snap1.terrainChunks,
      fogChunks: snap1.fogChunks,
    });
    big.setTerrain(5, 5, 0, 9); // different value
    const snap2 = big.snapshot();

    // Find the chunk containing (5,5,0) and verify it differs
    const chunk1 = snap1.terrainChunks?.find(c => c.cx === 0 && c.cy === 0 && c.cz === 0);
    const chunk2 = snap2.terrainChunks?.find(c => c.cx === 0 && c.cy === 0 && c.cz === 0);
    expect(chunk1).toBeDefined();
    expect(chunk2).toBeDefined();
    expect(chunk1!.b64).not.toBe(chunk2!.b64);
  });

  it("cache invalidated on reset", () => {
    const big = new GameState(BW, BH, BD);
    big.setTerrain(5, 5, 0, 3);
    big.snapshot(); // populate cache

    big.reset();
    big.setTerrain(5, 5, 0, 7); // different value
    const snap = big.snapshot();

    const chunk = snap.terrainChunks?.find(c => c.cx === 0 && c.cy === 0 && c.cz === 0);
    expect(chunk).toBeDefined();
    // Should encode the new value (7), not the cached old value (3)
    // Verify by round-tripping
    const gs2 = new GameState(BW, BH, BD);
    gs2.loadFromSnapshot(snap);
    expect(gs2.getTerrain(5, 5, 0)).toBe(7);
  });
});

// ---------------------------------------------------------------------------
// Phase 6a: Procgen sparse backing
// ---------------------------------------------------------------------------

describe("procgen sparse TerrainWriter", () => {
  // DENSE_VOLUME_LIMIT = 640K. 200x200x17 = 680K (sparse), 20x20x3 = 1200 (dense)
  it("generateMap produces chunked output for large maps", async () => {
    const { generateMap } = await import("./procgen/index.js");
    const result = generateMap({
      w: 200, h: 200, d: 17,
      seed: 42,
      biome: "cave",
    });
    // Large map should have chunked output
    expect(result.chunkMeta).toBeDefined();
    expect(result.terrainChunks).toBeDefined();
    expect(result.terrainChunks!.length).toBeGreaterThan(0);
    // Dense base64 should be empty for large maps
    expect(result.terrainB64).toBe("");
  });

  it("generateMap produces dense output for small maps", async () => {
    const { generateMap } = await import("./procgen/index.js");
    const result = generateMap({
      w: 20, h: 20, d: 3,
      seed: 42,
      biome: "cave",
    });
    // Small map should have dense base64 output
    expect(result.terrainB64.length).toBeGreaterThan(0);
    // No chunked output
    expect(result.chunkMeta).toBeUndefined();
  });

  it("chunked procgen output loads correctly into GameState", async () => {
    const { generateMap } = await import("./procgen/index.js");
    const result = generateMap({
      w: 200, h: 200, d: 17,
      seed: 42,
      biome: "cave",
    });

    const gs2 = new GameState(1, 1, 1);
    gs2.loadFromSnapshot({
      meta: result.meta,
      tokens: [],
      blocked: [],
      terrainB64: result.terrainB64,
      fogB64: result.fogB64,
      chunkMeta: result.chunkMeta,
      terrainChunks: result.terrainChunks,
      fogChunks: result.fogChunks,
    });

    expect(gs2.meta).toEqual({ w: 200, h: 200, d: 17 });
    expect(gs2.isSparse).toBe(true);

    // Verify terrain data survived round-trip by checking perfStats
    const stats = gs2.perfStats();
    expect(stats.terrainNonZeroCount).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// findTokenByName
// ---------------------------------------------------------------------------

describe("findTokenByName", () => {
  it("returns token with exact name match (case-sensitive)", () => {
    gs.spawnToken({ name: "Ranger", color: "#2ecc71", at: { x: 3, y: 3, z: 0 } });
    gs.spawnToken({ name: "Wizard", color: "#3498db", at: { x: 5, y: 5, z: 0 } });
    const found = gs.findTokenByName("Ranger");
    expect(found).not.toBeNull();
    expect(found!.name).toBe("Ranger");
    expect(found!.pos).toEqual({ x: 3, y: 3, z: 0 });
  });

  it("returns null for non-existent name", () => {
    gs.spawnToken({ name: "Ranger", color: "#2ecc71" });
    expect(gs.findTokenByName("ranger")).toBeNull(); // lowercase
    expect(gs.findTokenByName("Fighter")).toBeNull();
  });

  it("returns first match when duplicate names exist", () => {
    gs.spawnToken({ name: "Guard", color: "#e74c3c", at: { x: 0, y: 0, z: 0 } });
    gs.spawnToken({ name: "Guard", color: "#f39c12", at: { x: 1, y: 1, z: 0 } });
    const found = gs.findTokenByName("Guard");
    expect(found).not.toBeNull();
    expect(found!.name).toBe("Guard");
  });
});

// ---------------------------------------------------------------------------
// findNearestEmptyAdjacent
// ---------------------------------------------------------------------------

describe("findNearestEmptyAdjacent", () => {
  it("returns cardinal x+1 neighbor first when all empty", () => {
    const center = { x: 5, y: 5, z: 0 };
    const adj = gs.findNearestEmptyAdjacent(center);
    expect(adj).not.toBeNull();
    // First delta is [1,0,0]
    expect(adj).toEqual({ x: 6, y: 5, z: 0 });
  });

  it("skips occupied cells", () => {
    gs.spawnToken({ name: "A", color: "#fff", at: { x: 6, y: 5, z: 0 } }); // blocks x+1
    gs.spawnToken({ name: "B", color: "#fff", at: { x: 4, y: 5, z: 0 } }); // blocks x-1
    const adj = gs.findNearestEmptyAdjacent({ x: 5, y: 5, z: 0 });
    expect(adj).not.toBeNull();
    // Next is y+1
    expect(adj).toEqual({ x: 5, y: 6, z: 0 });
  });

  it("skips blocked cells", () => {
    gs.createBlock(6, 5, 0);
    gs.createBlock(4, 5, 0);
    gs.createBlock(5, 6, 0);
    gs.createBlock(5, 4, 0);
    const adj = gs.findNearestEmptyAdjacent({ x: 5, y: 5, z: 0 });
    expect(adj).not.toBeNull();
    // Diagonals: first is [1,1,0]
    expect(adj).toEqual({ x: 6, y: 6, z: 0 });
  });

  it("excludes self token from occupancy check", () => {
    const r = gs.spawnToken({ name: "Mover", color: "#fff", at: { x: 6, y: 5, z: 0 } });
    const moverId = r.token!.id;
    // x+1 is occupied by Mover, but excluded
    const adj = gs.findNearestEmptyAdjacent({ x: 5, y: 5, z: 0 }, moverId);
    expect(adj).toEqual({ x: 6, y: 5, z: 0 });
  });

  it("falls back to z neighbors when x/y are all blocked", () => {
    // Block all 8 x/y neighbors
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
      gs.createBlock(5 + dx, 5 + dy, 0);
    }
    const adj = gs.findNearestEmptyAdjacent({ x: 5, y: 5, z: 0 });
    expect(adj).not.toBeNull();
    // z+1
    expect(adj).toEqual({ x: 5, y: 5, z: 1 });
  });

  it("returns null when completely surrounded", () => {
    // Block all 8 x/y neighbors and 2 z neighbors
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
      gs.createBlock(5 + dx, 5 + dy, 0);
    }
    gs.createBlock(5, 5, 1); // z+1
    // z-1 is out of bounds (z=0 - 1 = -1)
    const adj = gs.findNearestEmptyAdjacent({ x: 5, y: 5, z: 0 });
    expect(adj).toBeNull();
  });

  it("skips out-of-bounds cells at map edge", () => {
    // Corner: only x+1, y+1, diagonal, z+1 are valid
    const adj = gs.findNearestEmptyAdjacent({ x: 0, y: 0, z: 0 });
    expect(adj).not.toBeNull();
    expect(adj).toEqual({ x: 1, y: 0, z: 0 });
  });
});
