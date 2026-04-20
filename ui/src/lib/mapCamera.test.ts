import { describe, it, expect } from "vitest";
import {
  worldToScreen,
  screenToWorld,
  snapToCell,
  cellToWorld,
  panCamera,
  zoomCamera,
  visibleCellRange,
  DEFAULT_CAMERA,
  MIN_ZOOM,
  MAX_ZOOM,
  type Camera,
} from "./mapCamera.js";

// ---------------------------------------------------------------------------
// worldToScreen / screenToWorld roundtrip
// ---------------------------------------------------------------------------

describe("worldToScreen / screenToWorld roundtrip", () => {
  const cases: { name: string; cam: Camera; wx: number; wy: number }[] = [
    { name: "identity camera", cam: { panX: 0, panY: 0, zoom: 1 }, wx: 100, wy: 200 },
    { name: "panned camera", cam: { panX: 50, panY: -30, zoom: 1 }, wx: 70, wy: 140 },
    { name: "zoomed camera", cam: { panX: 0, panY: 0, zoom: 2 }, wx: 35, wy: 60 },
    { name: "panned + zoomed", cam: { panX: 40, panY: 40, zoom: 1.5 }, wx: 210, wy: 350 },
    { name: "zoomed out", cam: { panX: 100, panY: 100, zoom: 0.5 }, wx: 300, wy: 400 },
    { name: "default camera", cam: DEFAULT_CAMERA, wx: 0, wy: 0 },
    { name: "origin with pan", cam: { panX: 40, panY: 40, zoom: 1 }, wx: 0, wy: 0 },
    { name: "negative world coords", cam: { panX: 0, panY: 0, zoom: 1 }, wx: -50, wy: -80 },
    { name: "fractional zoom", cam: { panX: 10, panY: 20, zoom: 0.73 }, wx: 155, wy: 222 },
  ];

  for (const { name, cam, wx, wy } of cases) {
    it(`roundtrips correctly: ${name}`, () => {
      const screen = worldToScreen(cam, wx, wy);
      const world = screenToWorld(cam, screen.x, screen.y);
      expect(world.x).toBeCloseTo(wx, 10);
      expect(world.y).toBeCloseTo(wy, 10);
    });
  }

  it("inverse of inverse is identity", () => {
    const cam: Camera = { panX: 33, panY: -17, zoom: 2.5 };
    const sx = 400;
    const sy = 300;
    const w = screenToWorld(cam, sx, sy);
    const s = worldToScreen(cam, w.x, w.y);
    expect(s.x).toBeCloseTo(sx, 10);
    expect(s.y).toBeCloseTo(sy, 10);
  });
});

// ---------------------------------------------------------------------------
// worldToScreen correctness
// ---------------------------------------------------------------------------

describe("worldToScreen", () => {
  it("applies zoom then pan", () => {
    const cam: Camera = { panX: 10, panY: 20, zoom: 2 };
    const s = worldToScreen(cam, 5, 15);
    expect(s.x).toBe(5 * 2 + 10); // 20
    expect(s.y).toBe(15 * 2 + 20); // 50
  });

  it("identity camera is passthrough", () => {
    const cam: Camera = { panX: 0, panY: 0, zoom: 1 };
    const s = worldToScreen(cam, 123, 456);
    expect(s.x).toBe(123);
    expect(s.y).toBe(456);
  });
});

// ---------------------------------------------------------------------------
// screenToWorld correctness
// ---------------------------------------------------------------------------

describe("screenToWorld", () => {
  it("inverts pan then zoom", () => {
    const cam: Camera = { panX: 10, panY: 20, zoom: 2 };
    const w = screenToWorld(cam, 20, 50);
    expect(w.x).toBe((20 - 10) / 2); // 5
    expect(w.y).toBe((50 - 20) / 2); // 15
  });
});

// ---------------------------------------------------------------------------
// snapToCell
// ---------------------------------------------------------------------------

describe("snapToCell", () => {
  it("snaps to cell (0,0) for origin", () => {
    expect(snapToCell(0, 0, 70)).toEqual({ cx: 0, cy: 0 });
  });

  it("snaps to correct cell in middle of grid", () => {
    expect(snapToCell(150, 220, 70)).toEqual({ cx: 2, cy: 3 });
  });

  it("snaps to cell boundary (right edge is next cell)", () => {
    expect(snapToCell(70, 0, 70)).toEqual({ cx: 1, cy: 0 });
  });

  it("snaps just before boundary stays in current cell", () => {
    expect(snapToCell(69.9, 0, 70)).toEqual({ cx: 0, cy: 0 });
  });

  it("negative coords produce negative cell indices", () => {
    expect(snapToCell(-10, -10, 70)).toEqual({ cx: -1, cy: -1 });
  });

  it("works with non-70 cell size", () => {
    expect(snapToCell(100, 100, 50)).toEqual({ cx: 2, cy: 2 });
  });
});

// ---------------------------------------------------------------------------
// cellToWorld
// ---------------------------------------------------------------------------

describe("cellToWorld", () => {
  it("cell (0,0) → world (0,0)", () => {
    expect(cellToWorld(0, 0, 70)).toEqual({ x: 0, y: 0 });
  });

  it("cell (3,5) → world (210,350) at cellPx=70", () => {
    expect(cellToWorld(3, 5, 70)).toEqual({ x: 210, y: 350 });
  });

  it("roundtrips with snapToCell", () => {
    const cellPx = 70;
    for (let cx = 0; cx < 10; cx++) {
      for (let cy = 0; cy < 10; cy++) {
        const w = cellToWorld(cx, cy, cellPx);
        // Add half cell to be safely inside
        const snapped = snapToCell(w.x + cellPx / 2, w.y + cellPx / 2, cellPx);
        expect(snapped).toEqual({ cx, cy });
      }
    }
  });
});

// ---------------------------------------------------------------------------
// panCamera
// ---------------------------------------------------------------------------

describe("panCamera", () => {
  it("adds dx,dy to pan", () => {
    const cam = panCamera({ panX: 10, panY: 20, zoom: 1 }, 5, -3);
    expect(cam.panX).toBe(15);
    expect(cam.panY).toBe(17);
    expect(cam.zoom).toBe(1);
  });

  it("does not mutate original", () => {
    const orig: Camera = { panX: 0, panY: 0, zoom: 1 };
    const result = panCamera(orig, 10, 10);
    expect(orig.panX).toBe(0);
    expect(result.panX).toBe(10);
  });
});

// ---------------------------------------------------------------------------
// zoomCamera
// ---------------------------------------------------------------------------

describe("zoomCamera", () => {
  it("zooms in keeping fixed point", () => {
    const cam: Camera = { panX: 0, panY: 0, zoom: 1 };
    const zoomed = zoomCamera(cam, 2, 100, 100);
    expect(zoomed.zoom).toBe(2);
    // Fixed point (100,100): screenToWorld before and after should match
    const wBefore = screenToWorld(cam, 100, 100);
    const wAfter = screenToWorld(zoomed, 100, 100);
    expect(wAfter.x).toBeCloseTo(wBefore.x, 10);
    expect(wAfter.y).toBeCloseTo(wBefore.y, 10);
  });

  it("clamps to MIN_ZOOM", () => {
    const cam: Camera = { panX: 0, panY: 0, zoom: MIN_ZOOM + 0.01 };
    const zoomed = zoomCamera(cam, 0.001, 0, 0);
    expect(zoomed.zoom).toBeGreaterThanOrEqual(MIN_ZOOM);
  });

  it("clamps to MAX_ZOOM", () => {
    const cam: Camera = { panX: 0, panY: 0, zoom: MAX_ZOOM - 0.01 };
    const zoomed = zoomCamera(cam, 100, 0, 0);
    expect(zoomed.zoom).toBeLessThanOrEqual(MAX_ZOOM);
  });

  it("does not mutate original", () => {
    const orig: Camera = { panX: 0, panY: 0, zoom: 1 };
    zoomCamera(orig, 2, 0, 0);
    expect(orig.zoom).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// visibleCellRange
// ---------------------------------------------------------------------------

describe("visibleCellRange", () => {
  it("returns full grid when everything is visible", () => {
    const cam: Camera = { panX: 0, panY: 0, zoom: 1 };
    const vr = visibleCellRange(cam, 700, 700, 70, 10, 10);
    expect(vr.x0).toBe(0);
    expect(vr.y0).toBe(0);
    expect(vr.x1).toBe(9);
    expect(vr.y1).toBe(9);
  });

  it("clamps to grid bounds", () => {
    const cam: Camera = { panX: -1000, panY: -1000, zoom: 1 };
    const vr = visibleCellRange(cam, 200, 200, 70, 10, 10);
    // Camera is panned far, visible area starts late
    expect(vr.x0).toBeGreaterThanOrEqual(0);
    expect(vr.y0).toBeGreaterThanOrEqual(0);
    expect(vr.x1).toBeLessThanOrEqual(9);
    expect(vr.y1).toBeLessThanOrEqual(9);
  });

  it("zoomed in shows fewer cells", () => {
    const cam: Camera = { panX: 0, panY: 0, zoom: 4 };
    const vr = visibleCellRange(cam, 280, 280, 70, 20, 20);
    // At 4x zoom, 280px = 1 cell visible
    expect(vr.x1 - vr.x0).toBeLessThan(5);
    expect(vr.y1 - vr.y0).toBeLessThan(5);
  });
});
