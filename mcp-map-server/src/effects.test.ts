/**
 * EffectStore unit tests.
 *
 * Covers:
 *   - Create, get, snapshot, delete
 *   - Budget enforcement (maxActiveEffects)
 *   - TTL expiry via cleanupExpired()
 *   - Rate limiting per session
 *   - Update (patch fields)
 *   - Persistent effects (ttlMs=0) are not expired
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EffectStore, type Effect } from "./effects.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeSpec(overrides?: Partial<Parameters<EffectStore["create"]>[0]>) {
  return {
    kind: "spell_cone",
    anchor: { type: "world" as const, pos: { x: 5, y: 5, z: 0 } },
    shape: { type: "cone" as const, radiusCells: 3, angleDeg: 90 },
    style: { palette: "fire", intensity: 0.8, opacity: 0.6 },
    ttlMs: 3000,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("EffectStore", () => {
  let store: EffectStore;

  beforeEach(() => {
    store = new EffectStore({ cleanupIntervalMs: 0 }); // disable auto-cleanup for deterministic tests
  });

  afterEach(() => {
    store.stop();
  });

  // -----------------------------------------------------------------------
  // CRUD
  // -----------------------------------------------------------------------

  it("create returns an effect with generated id and timing", () => {
    const result = store.create(makeSpec());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.effect.id).toBeTruthy();
    expect(result.effect.kind).toBe("spell_cone");
    expect(result.effect.timing.createdAtServerMs).toBeGreaterThan(0);
    expect(result.effect.timing.ttlMs).toBe(3000);
    expect(store.count).toBe(1);
  });

  it("get returns created effect by id", () => {
    const result = store.create(makeSpec());
    if (!result.ok) throw new Error("create failed");
    const got = store.get(result.effect.id);
    expect(got).toBeDefined();
    expect(got!.id).toBe(result.effect.id);
  });

  it("get returns undefined for unknown id", () => {
    expect(store.get("nonexistent")).toBeUndefined();
  });

  it("snapshot returns all effects as array", () => {
    store.create(makeSpec({ kind: "a" }));
    store.create(makeSpec({ kind: "b" }));
    const snap = store.snapshot();
    expect(snap).toHaveLength(2);
    expect(snap.map((e) => e.kind).sort()).toEqual(["a", "b"]);
  });

  it("delete removes effect and returns true", () => {
    const result = store.create(makeSpec());
    if (!result.ok) throw new Error("create failed");
    expect(store.delete(result.effect.id)).toBe(true);
    expect(store.count).toBe(0);
    expect(store.get(result.effect.id)).toBeUndefined();
  });

  it("delete returns false for unknown id", () => {
    expect(store.delete("nonexistent")).toBe(false);
  });

  // -----------------------------------------------------------------------
  // Update
  // -----------------------------------------------------------------------

  it("update patches style and shape fields", () => {
    const result = store.create(makeSpec());
    if (!result.ok) throw new Error("create failed");

    const updated = store.update(result.effect.id, {
      style: { opacity: 0.9 },
      shape: { type: "sphere", radiusCells: 5 },
    });

    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.effect.style.opacity).toBe(0.9);
    expect(updated.effect.style.palette).toBe("fire"); // unchanged field preserved
    expect(updated.effect.shape.type).toBe("sphere");
    expect(updated.effect.shape.radiusCells).toBe(5);
  });

  it("update rejects unknown id", () => {
    const result = store.update("nonexistent", { style: { opacity: 1 } });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("EFFECT_NOT_FOUND");
  });

  it("update patches ttlMs and phase", () => {
    const result = store.create(makeSpec({ ttlMs: 1000 }));
    if (!result.ok) throw new Error("create failed");

    const updated = store.update(result.effect.id, { ttlMs: 5000, phase: "linger" });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.effect.timing.ttlMs).toBe(5000);
    expect(updated.effect.timing.phase).toBe("linger");
  });

  // -----------------------------------------------------------------------
  // Budget
  // -----------------------------------------------------------------------

  it("rejects create when maxActiveEffects exceeded", () => {
    const small = new EffectStore({ maxActiveEffects: 2, cleanupIntervalMs: 0 });
    expect(small.create(makeSpec({ kind: "a" })).ok).toBe(true);
    expect(small.create(makeSpec({ kind: "b" })).ok).toBe(true);
    const third = small.create(makeSpec({ kind: "c" }));
    expect(third.ok).toBe(false);
    if (third.ok) return;
    expect(third.reason).toBe("EFFECT_LIMIT_REACHED");
  });

  // -----------------------------------------------------------------------
  // TTL expiry
  // -----------------------------------------------------------------------

  it("cleanupExpired removes effects past their TTL", () => {
    vi.useFakeTimers();
    try {
      const s = new EffectStore({ cleanupIntervalMs: 0 });
      const result = s.create(makeSpec({ ttlMs: 1000 }));
      expect(result.ok).toBe(true);

      // Not expired yet
      expect(s.cleanupExpired()).toHaveLength(0);
      expect(s.count).toBe(1);

      // Advance past TTL
      vi.advanceTimersByTime(1100);
      const expired = s.cleanupExpired();
      expect(expired).toHaveLength(1);
      expect(s.count).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("persistent effects (ttlMs=0) are never expired", () => {
    vi.useFakeTimers();
    try {
      const s = new EffectStore({ cleanupIntervalMs: 0 });
      s.create(makeSpec({ ttlMs: 0 }));

      vi.advanceTimersByTime(999_999);
      expect(s.cleanupExpired()).toHaveLength(0);
      expect(s.count).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("onExpired callback is invoked with expired effects", () => {
    vi.useFakeTimers();
    try {
      const s = new EffectStore({ cleanupIntervalMs: 0 });
      const cb = vi.fn();
      s.onExpired = cb;

      s.create(makeSpec({ ttlMs: 500 }));
      vi.advanceTimersByTime(600);
      s.cleanupExpired();

      expect(cb).toHaveBeenCalledTimes(1);
      expect(cb.mock.calls[0][0]).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("maxTtlMs clamps effect TTL on create", () => {
    const s = new EffectStore({ maxTtlMs: 5000, cleanupIntervalMs: 0 });
    const result = s.create(makeSpec({ ttlMs: 999_999 }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.effect.timing.ttlMs).toBe(5000);
  });

  // -----------------------------------------------------------------------
  // Rate limiting
  // -----------------------------------------------------------------------

  it("rate limits per session", () => {
    const s = new EffectStore({ rateLimit: 3, cleanupIntervalMs: 0 });
    expect(s.create(makeSpec(), "session1").ok).toBe(true);
    expect(s.create(makeSpec(), "session1").ok).toBe(true);
    expect(s.create(makeSpec(), "session1").ok).toBe(true);
    const fourth = s.create(makeSpec(), "session1");
    expect(fourth.ok).toBe(false);
    if (fourth.ok) return;
    expect(fourth.reason).toBe("RATE_LIMITED");
  });

  it("rate limit does not cross sessions", () => {
    const s = new EffectStore({ rateLimit: 2, cleanupIntervalMs: 0 });
    expect(s.create(makeSpec(), "session1").ok).toBe(true);
    expect(s.create(makeSpec(), "session1").ok).toBe(true);
    // session2 is independent
    expect(s.create(makeSpec(), "session2").ok).toBe(true);
    expect(s.create(makeSpec(), "session2").ok).toBe(true);
  });

  it("clearSession removes rate limit state", () => {
    const s = new EffectStore({ rateLimit: 1, cleanupIntervalMs: 0 });
    expect(s.create(makeSpec(), "s1").ok).toBe(true);
    expect(s.create(makeSpec(), "s1").ok).toBe(false); // rate limited
    s.clearSession("s1");
    // After clearing, the session can create again (timestamps gone)
    expect(s.create(makeSpec(), "s1").ok).toBe(true);
  });

  // -----------------------------------------------------------------------
  // Restore
  // -----------------------------------------------------------------------

  it("restore replaces all effects from snapshot", () => {
    store.create(makeSpec({ kind: "old" }));
    expect(store.count).toBe(1);

    const imported: Effect[] = [
      {
        id: "fx_1",
        kind: "imported_sphere",
        anchor: { type: "world", pos: { x: 0, y: 0, z: 0 } },
        shape: { type: "sphere", radiusCells: 2 },
        style: { palette: "ice", intensity: 1, opacity: 0.8 },
        timing: { createdAtServerMs: Date.now(), ttlMs: 0 },
      },
      {
        id: "fx_2",
        kind: "imported_ring",
        anchor: { type: "token", tokenId: "tok1" },
        shape: { type: "ring", radiusCells: 1 },
        style: { palette: "holy", intensity: 0.5, opacity: 0.3 },
        timing: { createdAtServerMs: Date.now(), ttlMs: 5000 },
      },
    ];

    store.restore(imported);
    expect(store.count).toBe(2);
    expect(store.get("fx_1")?.kind).toBe("imported_sphere");
    expect(store.get("fx_2")?.kind).toBe("imported_ring");
  });

  // -----------------------------------------------------------------------
  // Lifecycle (auto cleanup timer)
  // -----------------------------------------------------------------------

  it("start/stop manages cleanup interval", () => {
    vi.useFakeTimers();
    try {
      const s = new EffectStore({ cleanupIntervalMs: 100 });
      const cb = vi.fn();
      s.onExpired = cb;

      s.create(makeSpec({ ttlMs: 50 }));
      s.start();

      vi.advanceTimersByTime(150);
      expect(cb).toHaveBeenCalled();

      s.stop();
      cb.mockClear();

      // After stop, no more callbacks
      s.create(makeSpec({ ttlMs: 10 }));
      vi.advanceTimersByTime(200);
      expect(cb).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
