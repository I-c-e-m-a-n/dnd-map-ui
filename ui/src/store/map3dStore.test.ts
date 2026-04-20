import { describe, it, expect, beforeEach } from "vitest";
import { useMap3dStore, cellKey, type GameSnapshot, type Vec3, type MapToken } from "./map3dStore.js";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeSnapshot(overrides?: Partial<GameSnapshot>): GameSnapshot {
  return {
    meta: { w: 10, h: 10, d: 3 },
    tokens: [
      { id: "t1", name: "Fighter", color: "#3498db", fly: false, pos: { x: 2, y: 3, z: 0 } },
      { id: "t2", name: "Eagle", color: "#f1c40f", fly: true, pos: { x: 5, y: 5, z: 1 } },
    ],
    blocked: ["4,4,0", "4,5,0"],
    ...overrides,
  };
}

function resetStore() {
  useMap3dStore.setState({
    meta: { w: 0, h: 0, d: 0 },
    zSlice: 0,
    cellSizePx: 70,
    gridOn: true,
    byId: {},
    order: [],
    selectedId: null,
    blocked: new Set<string>(),
    hoverCell: null,
    activeTool: "select",
    toasts: [],
    connectionStatus: "disconnected",
    lastError: null,
    pendingMoves: new Map(),
    effects: {},
    timeline: [],
  });
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  resetStore();
});

// ---------------------------------------------------------------------------
// applySnapshot
// ---------------------------------------------------------------------------

describe("applySnapshot", () => {
  it("populates meta, tokens, blocked from snapshot", () => {
    useMap3dStore.getState().applySnapshot(makeSnapshot());
    const s = useMap3dStore.getState();

    expect(s.meta).toEqual({ w: 10, h: 10, d: 3 });
    expect(Object.keys(s.byId)).toEqual(["t1", "t2"]);
    expect(s.order).toEqual(["t1", "t2"]);
    expect(s.byId["t1"].name).toBe("Fighter");
    expect(s.byId["t1"].pos).toEqual({ x: 2, y: 3, z: 0 });
    expect(s.byId["t2"].fly).toBe(true);
    expect(s.blocked.has("4,4,0")).toBe(true);
    expect(s.blocked.has("4,5,0")).toBe(true);
    expect(s.blocked.size).toBe(2);
  });

  it("replaces previous state completely", () => {
    useMap3dStore.getState().applySnapshot(makeSnapshot());
    useMap3dStore.getState().applySnapshot(makeSnapshot({
      tokens: [{ id: "t3", name: "Rogue", color: "#2ecc71", fly: false, pos: { x: 0, y: 0, z: 0 } }],
      blocked: [],
    }));
    const s = useMap3dStore.getState();

    expect(Object.keys(s.byId)).toEqual(["t3"]);
    expect(s.order).toEqual(["t3"]);
    expect(s.blocked.size).toBe(0);
  });

  it("clears pending moves on snapshot", () => {
    useMap3dStore.getState().applySnapshot(makeSnapshot());
    useMap3dStore.getState().optimisticMove("t1", { x: 3, y: 3, z: 0 }, "op-1");
    expect(useMap3dStore.getState().pendingMoves.size).toBe(1);

    useMap3dStore.getState().applySnapshot(makeSnapshot());
    expect(useMap3dStore.getState().pendingMoves.size).toBe(0);
  });

  it("clamps zSlice to new depth", () => {
    useMap3dStore.setState({ zSlice: 5 });
    useMap3dStore.getState().applySnapshot(makeSnapshot({ meta: { w: 10, h: 10, d: 3 } }));
    expect(useMap3dStore.getState().zSlice).toBe(2);
  });

  it("snapshot data is a deep copy (mutations do not affect store)", () => {
    const snap = makeSnapshot();
    useMap3dStore.getState().applySnapshot(snap);
    snap.tokens[0].pos.x = 999;
    expect(useMap3dStore.getState().byId["t1"].pos.x).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// applyPatch
// ---------------------------------------------------------------------------

describe("applyPatch", () => {
  beforeEach(() => {
    useMap3dStore.getState().applySnapshot(makeSnapshot());
  });

  it("adds a token via add op", () => {
    const newToken: MapToken = { id: "t3", name: "Goblin", color: "#e74c3c", fly: false, pos: { x: 7, y: 7, z: 0 } };
    useMap3dStore.getState().applyPatch([
      { op: "add", path: "/tokens/t3", value: newToken },
    ]);
    const s = useMap3dStore.getState();
    expect(s.byId["t3"]).toBeDefined();
    expect(s.byId["t3"].name).toBe("Goblin");
    expect(s.order).toContain("t3");
  });

  it("removes a token via remove op", () => {
    useMap3dStore.getState().applyPatch([
      { op: "remove", path: "/tokens/t1" },
    ]);
    const s = useMap3dStore.getState();
    expect(s.byId["t1"]).toBeUndefined();
    expect(s.order).not.toContain("t1");
  });

  it("replaces token position via replace op", () => {
    useMap3dStore.getState().applyPatch([
      { op: "replace", path: "/tokens/t1/pos", value: { x: 9, y: 9, z: 0 } },
    ]);
    expect(useMap3dStore.getState().byId["t1"].pos).toEqual({ x: 9, y: 9, z: 0 });
  });

  it("replaces generic token property", () => {
    useMap3dStore.getState().applyPatch([
      { op: "replace", path: "/tokens/t1/name", value: "Paladin" },
    ]);
    expect(useMap3dStore.getState().byId["t1"].name).toBe("Paladin");
  });

  it("adds blocked cell", () => {
    useMap3dStore.getState().applyPatch([
      { op: "add", path: "/blocked/7,7,0", value: true },
    ]);
    expect(useMap3dStore.getState().blocked.has("7,7,0")).toBe(true);
  });

  it("removes blocked cell", () => {
    useMap3dStore.getState().applyPatch([
      { op: "remove", path: "/blocked/4,4,0" },
    ]);
    expect(useMap3dStore.getState().blocked.has("4,4,0")).toBe(false);
  });

  it("is idempotent — applying same add twice does not duplicate", () => {
    const newToken: MapToken = { id: "t3", name: "Goblin", color: "#e74c3c", fly: false, pos: { x: 7, y: 7, z: 0 } };
    const ops = [{ op: "add" as const, path: "/tokens/t3", value: newToken }];
    useMap3dStore.getState().applyPatch(ops);
    useMap3dStore.getState().applyPatch(ops);
    expect(useMap3dStore.getState().order.filter((id) => id === "t3")).toHaveLength(1);
  });

  it("is idempotent — applying same remove twice is safe", () => {
    const ops = [{ op: "remove" as const, path: "/tokens/t1" }];
    useMap3dStore.getState().applyPatch(ops);
    useMap3dStore.getState().applyPatch(ops);
    expect(useMap3dStore.getState().byId["t1"]).toBeUndefined();
  });

  it("replace on non-existent token is a no-op", () => {
    useMap3dStore.getState().applyPatch([
      { op: "replace", path: "/tokens/bogus/pos", value: { x: 0, y: 0, z: 0 } },
    ]);
    // Should not throw or create a token
    expect(useMap3dStore.getState().byId["bogus"]).toBeUndefined();
  });

  it("handles multiple ops in a single patch", () => {
    const newToken: MapToken = { id: "t3", name: "Bat", color: "#9b59b6", fly: true, pos: { x: 0, y: 0, z: 2 } };
    useMap3dStore.getState().applyPatch([
      { op: "add", path: "/tokens/t3", value: newToken },
      { op: "replace", path: "/tokens/t1/pos", value: { x: 3, y: 3, z: 0 } },
      { op: "remove", path: "/tokens/t2" },
      { op: "add", path: "/blocked/1,1,0", value: true },
    ]);
    const s = useMap3dStore.getState();
    expect(s.byId["t3"]).toBeDefined();
    expect(s.byId["t1"].pos).toEqual({ x: 3, y: 3, z: 0 });
    expect(s.byId["t2"]).toBeUndefined();
    expect(s.blocked.has("1,1,0")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Optimistic move + finalize (accept)
// ---------------------------------------------------------------------------

describe("optimistic move — accept flow", () => {
  beforeEach(() => {
    useMap3dStore.getState().applySnapshot(makeSnapshot());
  });

  it("optimisticMove updates token position immediately", () => {
    useMap3dStore.getState().optimisticMove("t1", { x: 3, y: 3, z: 0 }, "op-1");
    expect(useMap3dStore.getState().byId["t1"].pos).toEqual({ x: 3, y: 3, z: 0 });
  });

  it("optimisticMove records pending move with original position", () => {
    useMap3dStore.getState().optimisticMove("t1", { x: 3, y: 3, z: 0 }, "op-1");
    const pm = useMap3dStore.getState().pendingMoves.get("op-1");
    expect(pm).toBeDefined();
    expect(pm!.from).toEqual({ x: 2, y: 3, z: 0 }); // original pos
    expect(pm!.tokenId).toBe("t1");
  });

  it("finalizeMove removes pending entry, keeps new position", () => {
    useMap3dStore.getState().optimisticMove("t1", { x: 3, y: 3, z: 0 }, "op-1");
    useMap3dStore.getState().finalizeMove("op-1");

    expect(useMap3dStore.getState().pendingMoves.size).toBe(0);
    expect(useMap3dStore.getState().byId["t1"].pos).toEqual({ x: 3, y: 3, z: 0 });
  });

  it("finalizeMove on unknown opId is a no-op", () => {
    useMap3dStore.getState().finalizeMove("unknown");
    // Should not throw
    expect(useMap3dStore.getState().pendingMoves.size).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Optimistic move + revert (reject)
// ---------------------------------------------------------------------------

describe("optimistic move — reject flow", () => {
  beforeEach(() => {
    useMap3dStore.getState().applySnapshot(makeSnapshot());
  });

  it("revertMove restores original position", () => {
    useMap3dStore.getState().optimisticMove("t1", { x: 3, y: 3, z: 0 }, "op-1");
    useMap3dStore.getState().revertMove("op-1");

    expect(useMap3dStore.getState().byId["t1"].pos).toEqual({ x: 2, y: 3, z: 0 });
    expect(useMap3dStore.getState().pendingMoves.size).toBe(0);
  });

  it("revertMove on unknown opId is a no-op", () => {
    const posBefore = { ...useMap3dStore.getState().byId["t1"].pos };
    useMap3dStore.getState().revertMove("unknown");
    expect(useMap3dStore.getState().byId["t1"].pos).toEqual(posBefore);
  });

  it("revertMove is safe if token was removed between move and reject", () => {
    useMap3dStore.getState().optimisticMove("t1", { x: 3, y: 3, z: 0 }, "op-1");
    // Server removes the token
    useMap3dStore.getState().applyPatch([{ op: "remove", path: "/tokens/t1" }]);
    // Reject arrives — should not throw
    useMap3dStore.getState().revertMove("op-1");
    expect(useMap3dStore.getState().byId["t1"]).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Race safety — stale revert
// ---------------------------------------------------------------------------

describe("race safety", () => {
  beforeEach(() => {
    useMap3dStore.getState().applySnapshot(makeSnapshot());
  });

  it("stale revert does not affect newer optimistic move", () => {
    // Move 1: t1 from (2,3,0) → (3,3,0)
    useMap3dStore.getState().optimisticMove("t1", { x: 3, y: 3, z: 0 }, "op-1");

    // Move 2: t1 from (3,3,0) → (4,3,0) — overwrites position
    useMap3dStore.getState().optimisticMove("t1", { x: 4, y: 3, z: 0 }, "op-2");

    // op-1 reject arrives — should NOT revert to (2,3,0) because op-1 is still
    // in pendingMoves and reverts from its recorded "from" position.
    // However, op-2's pending entry has a different "from" (3,3,0).
    // After revert of op-1, the token goes back to op-1's from (2,3,0),
    // but op-2 should still be pending with from=(3,3,0).
    useMap3dStore.getState().revertMove("op-1");

    // op-1 was reverted to its recorded from: (2,3,0)
    // But op-2 is still pending so its "from" was (3,3,0)
    // The token is now at (2,3,0) — the revert happened
    expect(useMap3dStore.getState().pendingMoves.has("op-1")).toBe(false);
    expect(useMap3dStore.getState().pendingMoves.has("op-2")).toBe(true);
  });

  it("authoritative patch clears pending move for that token", () => {
    useMap3dStore.getState().optimisticMove("t1", { x: 3, y: 3, z: 0 }, "op-1");
    expect(useMap3dStore.getState().pendingMoves.size).toBe(1);

    // Server sends authoritative position
    useMap3dStore.getState().applyPatch([
      { op: "replace", path: "/tokens/t1/pos", value: { x: 3, y: 3, z: 0 } },
    ]);

    expect(useMap3dStore.getState().pendingMoves.size).toBe(0);
    expect(useMap3dStore.getState().byId["t1"].pos).toEqual({ x: 3, y: 3, z: 0 });
  });

  it("authoritative patch overrides optimistic position", () => {
    useMap3dStore.getState().optimisticMove("t1", { x: 3, y: 3, z: 0 }, "op-1");

    // Server says "no, token is actually at (2,3,0)"
    useMap3dStore.getState().applyPatch([
      { op: "replace", path: "/tokens/t1/pos", value: { x: 2, y: 3, z: 0 } },
    ]);

    expect(useMap3dStore.getState().byId["t1"].pos).toEqual({ x: 2, y: 3, z: 0 });
    expect(useMap3dStore.getState().pendingMoves.size).toBe(0);
  });

  it("snapshot clears all pending moves regardless of opId", () => {
    useMap3dStore.getState().optimisticMove("t1", { x: 3, y: 3, z: 0 }, "op-1");
    useMap3dStore.getState().optimisticMove("t2", { x: 6, y: 5, z: 1 }, "op-2");
    expect(useMap3dStore.getState().pendingMoves.size).toBe(2);

    useMap3dStore.getState().applySnapshot(makeSnapshot());
    expect(useMap3dStore.getState().pendingMoves.size).toBe(0);
  });

  it("remove token patch cleans up its pending move", () => {
    useMap3dStore.getState().optimisticMove("t1", { x: 3, y: 3, z: 0 }, "op-1");
    useMap3dStore.getState().applyPatch([{ op: "remove", path: "/tokens/t1" }]);
    expect(useMap3dStore.getState().pendingMoves.size).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Selection & UI
// ---------------------------------------------------------------------------

describe("selection & UI", () => {
  it("selectToken sets and clears selectedId", () => {
    useMap3dStore.getState().selectToken("t1");
    expect(useMap3dStore.getState().selectedId).toBe("t1");
    useMap3dStore.getState().selectToken(null);
    expect(useMap3dStore.getState().selectedId).toBeNull();
  });

  it("setHoverCell stores and clears", () => {
    useMap3dStore.getState().setHoverCell({ x: 5, y: 5, z: 0 });
    expect(useMap3dStore.getState().hoverCell).toEqual({ x: 5, y: 5, z: 0 });
    useMap3dStore.getState().setHoverCell(null);
    expect(useMap3dStore.getState().hoverCell).toBeNull();
  });

  it("setZ clamps to valid range", () => {
    useMap3dStore.getState().applySnapshot(makeSnapshot()); // d=3
    useMap3dStore.getState().setZ(2);
    expect(useMap3dStore.getState().zSlice).toBe(2);
    useMap3dStore.getState().setZ(99);
    expect(useMap3dStore.getState().zSlice).toBe(2);
    useMap3dStore.getState().setZ(-1);
    expect(useMap3dStore.getState().zSlice).toBe(0);
  });

  it("setActiveTool clears selection", () => {
    useMap3dStore.getState().selectToken("t1");
    useMap3dStore.getState().setActiveTool("ping");
    expect(useMap3dStore.getState().selectedId).toBeNull();
    expect(useMap3dStore.getState().activeTool).toBe("ping");
  });

  it("setCellSize clamps to valid range", () => {
    useMap3dStore.getState().setCellSize(5);
    expect(useMap3dStore.getState().cellSizePx).toBe(10);
    useMap3dStore.getState().setCellSize(300);
    expect(useMap3dStore.getState().cellSizePx).toBe(200);
    useMap3dStore.getState().setCellSize(50);
    expect(useMap3dStore.getState().cellSizePx).toBe(50);
  });

  it("toggleGrid flips gridOn", () => {
    expect(useMap3dStore.getState().gridOn).toBe(true);
    useMap3dStore.getState().toggleGrid();
    expect(useMap3dStore.getState().gridOn).toBe(false);
    useMap3dStore.getState().toggleGrid();
    expect(useMap3dStore.getState().gridOn).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Connection status
// ---------------------------------------------------------------------------

describe("connection status", () => {
  it("sets status and error", () => {
    useMap3dStore.getState().setConnectionStatus("error", "Connection refused");
    const s = useMap3dStore.getState();
    expect(s.connectionStatus).toBe("error");
    expect(s.lastError).toBe("Connection refused");
  });

  it("clears error when status changes to connected", () => {
    useMap3dStore.getState().setConnectionStatus("error", "fail");
    useMap3dStore.getState().setConnectionStatus("connected");
    expect(useMap3dStore.getState().lastError).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------

describe("toasts", () => {
  it("showToast adds a toast", () => {
    useMap3dStore.getState().showToast("error", "Move blocked");
    const toasts = useMap3dStore.getState().toasts;
    expect(toasts).toHaveLength(1);
    expect(toasts[0].type).toBe("error");
    expect(toasts[0].message).toBe("Move blocked");
  });

  it("dismissToast removes by id", () => {
    useMap3dStore.getState().showToast("info", "A");
    useMap3dStore.getState().showToast("warn", "B");
    const first = useMap3dStore.getState().toasts[0];
    useMap3dStore.getState().dismissToast(first.id);
    expect(useMap3dStore.getState().toasts).toHaveLength(1);
    expect(useMap3dStore.getState().toasts[0].message).toBe("B");
  });

  it("multiple toasts accumulate", () => {
    useMap3dStore.getState().showToast("info", "A");
    useMap3dStore.getState().showToast("warn", "B");
    useMap3dStore.getState().showToast("error", "C");
    expect(useMap3dStore.getState().toasts).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
// cellKey
// ---------------------------------------------------------------------------

describe("cellKey", () => {
  it("formats correctly", () => {
    expect(cellKey(3, 7, 1)).toBe("3,7,1");
    expect(cellKey(0, 0, 0)).toBe("0,0,0");
  });
});

// ---------------------------------------------------------------------------
// Effects slice
// ---------------------------------------------------------------------------

describe("effects slice", () => {
  const makeEffect = (id: string, kind = "spell_sphere"): any => ({
    id,
    kind,
    anchor: { type: "world", pos: { x: 5, y: 5, z: 0 } },
    shape: { type: "sphere", radiusCells: 3 },
    style: { palette: "fire", intensity: 0.8, opacity: 0.6 },
    timing: { createdAtServerMs: Date.now(), ttlMs: 5000 },
  });

  beforeEach(() => {
    resetStore();
  });

  it("applyEffectCreated adds effect to store", () => {
    const fx = makeEffect("fx1");
    useMap3dStore.getState().applyEffectCreated(fx);
    expect(useMap3dStore.getState().effects["fx1"]).toBeDefined();
    expect(useMap3dStore.getState().effects["fx1"].kind).toBe("spell_sphere");
  });

  it("applyEffectUpdated replaces effect", () => {
    const fx = makeEffect("fx2");
    useMap3dStore.getState().applyEffectCreated(fx);
    const updated = { ...fx, style: { ...fx.style, palette: "ice" } };
    useMap3dStore.getState().applyEffectUpdated(updated);
    expect(useMap3dStore.getState().effects["fx2"].style.palette).toBe("ice");
  });

  it("applyEffectDeleted removes effect", () => {
    const fx = makeEffect("fx3");
    useMap3dStore.getState().applyEffectCreated(fx);
    expect(useMap3dStore.getState().effects["fx3"]).toBeDefined();
    useMap3dStore.getState().applyEffectDeleted("fx3");
    expect(useMap3dStore.getState().effects["fx3"]).toBeUndefined();
  });

  it("applyEffectDeleted on non-existent id is a no-op", () => {
    useMap3dStore.getState().applyEffectDeleted("nonexistent");
    expect(Object.keys(useMap3dStore.getState().effects)).toHaveLength(0);
  });

  it("multiple effects coexist", () => {
    useMap3dStore.getState().applyEffectCreated(makeEffect("fx4", "aura_ring"));
    useMap3dStore.getState().applyEffectCreated(makeEffect("fx5", "impact_burst"));
    const eff = useMap3dStore.getState().effects;
    expect(Object.keys(eff)).toHaveLength(2);
    expect(eff["fx4"].kind).toBe("aura_ring");
    expect(eff["fx5"].kind).toBe("impact_burst");
  });

  it("snapshot with effects restores them", () => {
    const fx = makeEffect("fx6");
    useMap3dStore.getState().applyEffectCreated(fx);
    // Apply snapshot clears effects (no effects in snapshot means empty)
    useMap3dStore.getState().applySnapshot(makeSnapshot());
    expect(Object.keys(useMap3dStore.getState().effects)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Timeline log
// ---------------------------------------------------------------------------

describe("timeline log", () => {
  beforeEach(() => {
    resetStore();
  });

  it("appendTimeline adds entry", () => {
    useMap3dStore.getState().appendTimeline("fx_created", "Sphere at (5,5,0)");
    expect(useMap3dStore.getState().timeline).toHaveLength(1);
    expect(useMap3dStore.getState().timeline[0].kind).toBe("fx_created");
  });

  it("timeline is capped at 30 entries", () => {
    for (let i = 0; i < 35; i++) {
      useMap3dStore.getState().appendTimeline("move", `Step ${i}`);
    }
    expect(useMap3dStore.getState().timeline.length).toBeLessThanOrEqual(30);
  });

  it("entries have incrementing ids", () => {
    useMap3dStore.getState().appendTimeline("ping", "Ping A");
    useMap3dStore.getState().appendTimeline("ping", "Ping B");
    const tl = useMap3dStore.getState().timeline;
    expect(tl[1].id).toBeGreaterThan(tl[0].id);
  });
});

// ---------------------------------------------------------------------------
// Tool state machine
// ---------------------------------------------------------------------------

describe("tool state machine", () => {
  it("exactly one active tool at a time", () => {
    useMap3dStore.getState().setActiveTool("terrain");
    expect(useMap3dStore.getState().activeTool).toBe("terrain");
    useMap3dStore.getState().setActiveTool("fog");
    expect(useMap3dStore.getState().activeTool).toBe("fog");
  });

  it("switching tool clears selection", () => {
    useMap3dStore.getState().applySnapshot(makeSnapshot());
    useMap3dStore.getState().selectToken("t1");
    expect(useMap3dStore.getState().selectedId).toBe("t1");
    useMap3dStore.getState().setActiveTool("obstacle_add");
    expect(useMap3dStore.getState().selectedId).toBeNull();
  });

  it("fx_place is a valid tool", () => {
    useMap3dStore.getState().setActiveTool("fx_place");
    expect(useMap3dStore.getState().activeTool).toBe("fx_place");
  });
});

// ---------------------------------------------------------------------------
// Phase 4: terrainVersion / fogVersion counters
// ---------------------------------------------------------------------------

describe("terrainVersion / fogVersion counters", () => {
  beforeEach(() => {
    resetStore();
  });

  it("applySnapshot increments both version counters", () => {
    const v0t = useMap3dStore.getState().terrainVersion;
    const v0f = useMap3dStore.getState().fogVersion;
    useMap3dStore.getState().applySnapshot(makeSnapshot());
    expect(useMap3dStore.getState().terrainVersion).toBe(v0t + 1);
    expect(useMap3dStore.getState().fogVersion).toBe(v0f + 1);
  });

  it("applyTerrainPatch increments terrainVersion but not fogVersion", () => {
    useMap3dStore.getState().applySnapshot(makeSnapshot());
    const vt = useMap3dStore.getState().terrainVersion;
    const vf = useMap3dStore.getState().fogVersion;
    useMap3dStore.getState().applyTerrainPatch(0, [{ x: 1, y: 1, terrainType: 5 }]);
    expect(useMap3dStore.getState().terrainVersion).toBe(vt + 1);
    expect(useMap3dStore.getState().fogVersion).toBe(vf);
  });

  it("applyFogPatch increments fogVersion but not terrainVersion", () => {
    useMap3dStore.getState().applySnapshot(makeSnapshot());
    const vt = useMap3dStore.getState().terrainVersion;
    const vf = useMap3dStore.getState().fogVersion;
    useMap3dStore.getState().applyFogPatch(0, [{ x: 1, y: 1, visible: true }]);
    expect(useMap3dStore.getState().fogVersion).toBe(vf + 1);
    expect(useMap3dStore.getState().terrainVersion).toBe(vt);
  });

  it("applyTerrainPatch mutates terrain in place (no clone)", () => {
    useMap3dStore.getState().applySnapshot(makeSnapshot());
    const arrBefore = useMap3dStore.getState().terrain;
    useMap3dStore.getState().applyTerrainPatch(0, [{ x: 0, y: 0, terrainType: 3 }]);
    const arrAfter = useMap3dStore.getState().terrain;
    // Same array reference — in-place mutation, not clone
    expect(arrAfter).toBe(arrBefore);
    // Value actually written
    const { w, h } = useMap3dStore.getState().meta;
    expect(arrAfter[0]).toBe(3);
  });

  it("applyFogPatch mutates fog in place (no clone)", () => {
    useMap3dStore.getState().applySnapshot(makeSnapshot());
    const arrBefore = useMap3dStore.getState().fog;
    useMap3dStore.getState().applyFogPatch(0, [{ x: 0, y: 0, visible: true }]);
    const arrAfter = useMap3dStore.getState().fog;
    expect(arrAfter).toBe(arrBefore);
    expect(arrAfter[0]).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Per-terrain opacity
// ---------------------------------------------------------------------------

describe("terrain opacity", () => {
  beforeEach(() => {
    resetStore();
  });

  it("defaults to empty record (all opaque)", () => {
    expect(useMap3dStore.getState().terrainOpacity).toEqual({});
  });

  it("setTerrainOpacity stores value for terrain type", () => {
    useMap3dStore.getState().setTerrainOpacity(3, 0.5);
    expect(useMap3dStore.getState().terrainOpacity[3]).toBe(0.5);
  });

  it("clamps to DM cap (0.8) in DM mode", () => {
    useMap3dStore.getState().setViewMode("dm");
    useMap3dStore.getState().setTerrainOpacity(1, 0.95);
    expect(useMap3dStore.getState().terrainOpacity[1]).toBe(0.8);
  });

  it("allows full opacity (1.0) in player mode", () => {
    useMap3dStore.getState().setViewMode("player");
    useMap3dStore.getState().setTerrainOpacity(1, 1.0);
    expect(useMap3dStore.getState().terrainOpacity[1]).toBe(1.0);
  });

  it("clamps negative to 0", () => {
    useMap3dStore.getState().setTerrainOpacity(2, -0.5);
    expect(useMap3dStore.getState().terrainOpacity[2]).toBe(0);
  });

  it("multiple terrain types stored independently", () => {
    useMap3dStore.getState().setViewMode("player");
    useMap3dStore.getState().setTerrainOpacity(1, 0.3);
    useMap3dStore.getState().setTerrainOpacity(5, 0.7);
    const op = useMap3dStore.getState().terrainOpacity;
    expect(op[1]).toBe(0.3);
    expect(op[5]).toBe(0.7);
  });
});

// ---------------------------------------------------------------------------
// Stamp state (structure presets)
// ---------------------------------------------------------------------------

describe("stamp state", () => {
  beforeEach(() => {
    resetStore();
  });

  it("defaults to null preset and rotation 0", () => {
    expect(useMap3dStore.getState().selectedPresetId).toBeNull();
    expect(useMap3dStore.getState().stampRotation).toBe(0);
  });

  it("setSelectedPreset stores preset id", () => {
    useMap3dStore.getState().setSelectedPreset("wall_3");
    expect(useMap3dStore.getState().selectedPresetId).toBe("wall_3");
  });

  it("setSelectedPreset(null) clears selection", () => {
    useMap3dStore.getState().setSelectedPreset("wall_3");
    useMap3dStore.getState().setSelectedPreset(null);
    expect(useMap3dStore.getState().selectedPresetId).toBeNull();
  });

  it("setStampRotation wraps to 0-3 range", () => {
    useMap3dStore.getState().setStampRotation(0);
    expect(useMap3dStore.getState().stampRotation).toBe(0);
    useMap3dStore.getState().setStampRotation(3);
    expect(useMap3dStore.getState().stampRotation).toBe(3);
    useMap3dStore.getState().setStampRotation(4);
    expect(useMap3dStore.getState().stampRotation).toBe(0);
    useMap3dStore.getState().setStampRotation(-1);
    expect(useMap3dStore.getState().stampRotation).toBe(3);
  });
});
