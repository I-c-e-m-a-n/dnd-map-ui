import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  keyToDelta,
  isFocusBlocked,
  createThrottle,
  THROTTLE_MS,
  attachKeyHandlers,
  type KeyMoveDelta,
} from "./keyboardMovement.js";
import { useMap3dStore } from "../store/map3dStore.js";

// ---------------------------------------------------------------------------
// keyToDelta — direction mapping
// ---------------------------------------------------------------------------

describe("keyToDelta", () => {
  const cases: { key: string; shift: boolean; expected: KeyMoveDelta | null }[] = [
    { key: "w", shift: false, expected: { dx: 0, dy: -1, dz: 0 } },
    { key: "W", shift: false, expected: { dx: 0, dy: -1, dz: 0 } },
    { key: "ArrowUp", shift: false, expected: { dx: 0, dy: -1, dz: 0 } },
    { key: "s", shift: false, expected: { dx: 0, dy: 1, dz: 0 } },
    { key: "S", shift: false, expected: { dx: 0, dy: 1, dz: 0 } },
    { key: "ArrowDown", shift: false, expected: { dx: 0, dy: 1, dz: 0 } },
    { key: "a", shift: false, expected: { dx: -1, dy: 0, dz: 0 } },
    { key: "A", shift: false, expected: { dx: -1, dy: 0, dz: 0 } },
    { key: "ArrowLeft", shift: false, expected: { dx: -1, dy: 0, dz: 0 } },
    { key: "d", shift: false, expected: { dx: 1, dy: 0, dz: 0 } },
    { key: "D", shift: false, expected: { dx: 1, dy: 0, dz: 0 } },
    { key: "ArrowRight", shift: false, expected: { dx: 1, dy: 0, dz: 0 } },
    { key: " ", shift: false, expected: { dx: 0, dy: 0, dz: 1 } },
    { key: " ", shift: true, expected: { dx: 0, dy: 0, dz: -1 } },
    { key: "q", shift: false, expected: null },
    { key: "Enter", shift: false, expected: null },
    { key: "Escape", shift: false, expected: null },
    { key: "1", shift: false, expected: null },
  ];

  for (const { key, shift, expected } of cases) {
    const label = `key="${key}" shift=${shift}`;
    it(`returns ${expected ? JSON.stringify(expected) : "null"} for ${label}`, () => {
      expect(keyToDelta(key, shift)).toEqual(expected);
    });
  }
});

// ---------------------------------------------------------------------------
// createThrottle
// ---------------------------------------------------------------------------

describe("createThrottle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows the first call", () => {
    const t = createThrottle(100);
    expect(t.tryAcquire()).toBe(true);
  });

  it("blocks a second call within the interval", () => {
    const t = createThrottle(100);
    expect(t.tryAcquire()).toBe(true);
    expect(t.tryAcquire()).toBe(false);
  });

  it("allows a call after the interval elapses", () => {
    const t = createThrottle(100);
    expect(t.tryAcquire()).toBe(true);
    vi.advanceTimersByTime(101);
    expect(t.tryAcquire()).toBe(true);
  });

  it("blocks rapid-fire calls, only allowing at throttle rate", () => {
    const t = createThrottle(100);
    let allowed = 0;
    for (let i = 0; i < 20; i++) {
      if (t.tryAcquire()) allowed++;
      vi.advanceTimersByTime(10); // 10ms per iteration, 200ms total
    }
    // Over 200ms at 100ms throttle: first at 0ms, second at ~100ms, third at ~200ms
    expect(allowed).toBeGreaterThanOrEqual(2);
    expect(allowed).toBeLessThanOrEqual(3);
  });

  it("reset allows immediate re-acquire", () => {
    const t = createThrottle(100);
    expect(t.tryAcquire()).toBe(true);
    expect(t.tryAcquire()).toBe(false);
    t.reset();
    expect(t.tryAcquire()).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// isFocusBlocked
// ---------------------------------------------------------------------------

describe("isFocusBlocked", () => {
  it("returns false when no element is focused", () => {
    // In jsdom, document.activeElement is typically <body>
    expect(isFocusBlocked()).toBe(false);
  });

  it("returns true when an input is focused", () => {
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    expect(isFocusBlocked()).toBe(true);
    document.body.removeChild(input);
  });

  it("returns true when a textarea is focused", () => {
    const ta = document.createElement("textarea");
    document.body.appendChild(ta);
    ta.focus();
    expect(isFocusBlocked()).toBe(true);
    document.body.removeChild(ta);
  });

  it("returns true when a select is focused", () => {
    const sel = document.createElement("select");
    document.body.appendChild(sel);
    sel.focus();
    expect(isFocusBlocked()).toBe(true);
    document.body.removeChild(sel);
  });

  it("returns true for contentEditable elements", () => {
    const div = document.createElement("div");
    div.setAttribute("contenteditable", "true");
    document.body.appendChild(div);
    div.focus();
    expect(isFocusBlocked()).toBe(true);
    document.body.removeChild(div);
  });

  it("returns false for a normal div", () => {
    const div = document.createElement("div");
    div.tabIndex = 0;
    document.body.appendChild(div);
    div.focus();
    expect(isFocusBlocked()).toBe(false);
    document.body.removeChild(div);
  });
});

// ---------------------------------------------------------------------------
// attachKeyHandlers — integration
// ---------------------------------------------------------------------------

describe("attachKeyHandlers", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.useFakeTimers();

    container = document.createElement("div");
    container.tabIndex = 0;
    document.body.appendChild(container);
    container.focus();

    // Set up a minimal store state with a selected token on a 10x10x3 grid
    const store = useMap3dStore.getState();
    store.applySnapshot({
      meta: { w: 10, h: 10, d: 3 },
      tokens: [
        { id: "t1", name: "Fighter", color: "#ff0000", fly: false, pos: { x: 5, y: 5, z: 0 } },
      ],
      blocked: [],
    });
    store.selectToken("t1");
  });

  afterEach(() => {
    document.body.removeChild(container);
    vi.useRealTimers();

    // Reset store
    const store = useMap3dStore.getState();
    store.applySnapshot({
      meta: { w: 0, h: 0, d: 0 },
      tokens: [],
      blocked: [],
    });
    store.selectToken(null);
  });

  function fireKey(key: string, opts: Partial<KeyboardEventInit> = {}) {
    container.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, ...opts })
    );
  }

  it("moves token north on W key (local-only mode)", () => {
    const handle = attachKeyHandlers(container, null);

    fireKey("w");

    const token = useMap3dStore.getState().byId["t1"];
    expect(token.pos).toEqual({ x: 5, y: 4, z: 0 });

    handle.detach();
  });

  it("moves token south on S key", () => {
    const handle = attachKeyHandlers(container, null);

    fireKey("s");

    const token = useMap3dStore.getState().byId["t1"];
    expect(token.pos).toEqual({ x: 5, y: 6, z: 0 });

    handle.detach();
  });

  it("moves token west on A key", () => {
    const handle = attachKeyHandlers(container, null);

    fireKey("a");

    const token = useMap3dStore.getState().byId["t1"];
    expect(token.pos).toEqual({ x: 4, y: 5, z: 0 });

    handle.detach();
  });

  it("moves token east on D key", () => {
    const handle = attachKeyHandlers(container, null);

    fireKey("d");

    const token = useMap3dStore.getState().byId["t1"];
    expect(token.pos).toEqual({ x: 6, y: 5, z: 0 });

    handle.detach();
  });

  it("moves token up on Space", () => {
    const handle = attachKeyHandlers(container, null);

    fireKey(" ");

    const token = useMap3dStore.getState().byId["t1"];
    expect(token.pos).toEqual({ x: 5, y: 5, z: 1 });

    handle.detach();
  });

  it("moves token down on Shift+Space", () => {
    // Place token at z=1 so it can descend
    useMap3dStore.getState().optimisticMove(
      "t1", { x: 5, y: 5, z: 1 }, "setup-z"
    );
    useMap3dStore.getState().finalizeMove("setup-z");

    const handle = attachKeyHandlers(container, null);

    fireKey(" ", { shiftKey: true });

    const token = useMap3dStore.getState().byId["t1"];
    expect(token.pos).toEqual({ x: 5, y: 5, z: 0 });

    handle.detach();
  });

  it("supports arrow keys", () => {
    const handle = attachKeyHandlers(container, null);

    fireKey("ArrowRight");

    const token = useMap3dStore.getState().byId["t1"];
    expect(token.pos).toEqual({ x: 6, y: 5, z: 0 });

    handle.detach();
  });

  it("does not move when no token is selected", () => {
    useMap3dStore.getState().selectToken(null);
    const handle = attachKeyHandlers(container, null);

    fireKey("w");

    const token = useMap3dStore.getState().byId["t1"];
    expect(token.pos).toEqual({ x: 5, y: 5, z: 0 });

    handle.detach();
  });

  it("does not move out of bounds (north edge)", () => {
    // Move token to y=0
    useMap3dStore.getState().optimisticMove(
      "t1", { x: 5, y: 0, z: 0 }, "edge-setup"
    );
    useMap3dStore.getState().finalizeMove("edge-setup");

    const handle = attachKeyHandlers(container, null);

    fireKey("w"); // y-1 would be -1, out of bounds

    const token = useMap3dStore.getState().byId["t1"];
    expect(token.pos.y).toBe(0);

    handle.detach();
  });

  it("does not move out of bounds (east edge)", () => {
    useMap3dStore.getState().optimisticMove(
      "t1", { x: 9, y: 5, z: 0 }, "edge-setup"
    );
    useMap3dStore.getState().finalizeMove("edge-setup");

    const handle = attachKeyHandlers(container, null);

    fireKey("d"); // x+1 would be 10 (meta.w=10), out of bounds

    const token = useMap3dStore.getState().byId["t1"];
    expect(token.pos.x).toBe(9);

    handle.detach();
  });

  it("does not move out of bounds (z ceiling)", () => {
    useMap3dStore.getState().optimisticMove(
      "t1", { x: 5, y: 5, z: 2 }, "z-setup"
    );
    useMap3dStore.getState().finalizeMove("z-setup");

    const handle = attachKeyHandlers(container, null);

    fireKey(" "); // z+1 would be 3 (meta.d=3), out of bounds

    const token = useMap3dStore.getState().byId["t1"];
    expect(token.pos.z).toBe(2);

    handle.detach();
  });

  it("throttles rapid key presses", () => {
    const handle = attachKeyHandlers(container, null);

    // Fire W 5 times in rapid succession (no time advancement)
    for (let i = 0; i < 5; i++) {
      fireKey("w");
    }

    // Only the first should have gone through due to throttle
    const token = useMap3dStore.getState().byId["t1"];
    expect(token.pos.y).toBe(4); // Only moved once from y=5

    handle.detach();
  });

  it("allows movement after throttle interval", () => {
    const handle = attachKeyHandlers(container, null);

    fireKey("w"); // y: 5 → 4
    expect(useMap3dStore.getState().byId["t1"].pos.y).toBe(4);

    vi.advanceTimersByTime(THROTTLE_MS + 1);

    fireKey("w"); // y: 4 → 3
    expect(useMap3dStore.getState().byId["t1"].pos.y).toBe(3);

    handle.detach();
  });

  it("ignores non-movement keys", () => {
    const handle = attachKeyHandlers(container, null);

    fireKey("q");
    fireKey("Enter");
    fireKey("Escape");

    const token = useMap3dStore.getState().byId["t1"];
    expect(token.pos).toEqual({ x: 5, y: 5, z: 0 });

    handle.detach();
  });

  it("detach removes the listener", () => {
    const handle = attachKeyHandlers(container, null);
    handle.detach();

    vi.advanceTimersByTime(THROTTLE_MS + 1);
    fireKey("w");

    const token = useMap3dStore.getState().byId["t1"];
    expect(token.pos).toEqual({ x: 5, y: 5, z: 0 });
  });

  it("multiple sequential moves accumulate", () => {
    const handle = attachKeyHandlers(container, null);

    fireKey("d"); // x: 5 → 6
    vi.advanceTimersByTime(THROTTLE_MS + 1);
    fireKey("d"); // x: 6 → 7
    vi.advanceTimersByTime(THROTTLE_MS + 1);
    fireKey("s"); // y: 5 → 6

    const token = useMap3dStore.getState().byId["t1"];
    expect(token.pos).toEqual({ x: 7, y: 6, z: 0 });

    handle.detach();
  });
});
