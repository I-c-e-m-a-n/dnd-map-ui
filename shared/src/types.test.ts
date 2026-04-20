import { describe, it, expect } from "vitest";
import {
  TokenSchema,
  WallSchema,
  FogStateSchema,
  SceneSchema,
  GridConfigSchema,
  Vec2Schema,
  ColorSchema,
} from "./types.js";

describe("Vec2Schema", () => {
  it("accepts valid coordinates", () => {
    expect(Vec2Schema.parse({ x: 10, y: 20 })).toEqual({ x: 10, y: 20 });
  });
  it("rejects missing fields", () => {
    expect(() => Vec2Schema.parse({ x: 10 })).toThrow();
  });
});

describe("ColorSchema", () => {
  it("accepts valid hex", () => {
    expect(ColorSchema.parse("#ff00aa")).toBe("#ff00aa");
  });
  it("rejects invalid hex", () => {
    expect(() => ColorSchema.parse("red")).toThrow();
    expect(() => ColorSchema.parse("#fff")).toThrow();
  });
});

describe("TokenSchema", () => {
  it("parses minimal token with defaults", () => {
    const t = TokenSchema.parse({ id: "t1", label: "Goblin", x: 70, y: 140 });
    expect(t.width).toBe(1);
    expect(t.height).toBe(1);
    expect(t.color).toBe("#e74c3c");
    expect(t.layer).toBe("tokens");
    expect(t.visible).toBe(true);
    expect(t.conditions).toEqual([]);
  });
  it("rejects non-positive width", () => {
    expect(() =>
      TokenSchema.parse({ id: "t1", label: "X", x: 0, y: 0, width: 0 })
    ).toThrow();
  });
});

describe("WallSchema", () => {
  it("parses with defaults", () => {
    const w = WallSchema.parse({ id: "w1", x1: 0, y1: 0, x2: 70, y2: 0 });
    expect(w.wallType).toBe("wall");
    expect(w.blocksVision).toBe(true);
    expect(w.blocksMovement).toBe(true);
    expect(w.doorOpen).toBe(false);
  });
});

describe("FogStateSchema", () => {
  it("defaults to hidden with no rects", () => {
    const f = FogStateSchema.parse({});
    expect(f.mode).toBe("hidden");
    expect(f.revealedRects).toEqual([]);
  });
});

describe("GridConfigSchema", () => {
  it("applies defaults", () => {
    const g = GridConfigSchema.parse({});
    expect(g.cellPx).toBe(70);
    expect(g.cols).toBe(20);
    expect(g.rows).toBe(15);
  });
});

describe("SceneSchema", () => {
  it("parses minimal scene", () => {
    const s = SceneSchema.parse({ id: "s1", name: "Test", grid: {} });
    expect(s.tokens).toEqual([]);
    expect(s.walls).toEqual([]);
    expect(s.fog.mode).toBe("hidden");
    expect(s.bgColor).toBe("#1a1a2e");
    expect(s.version).toBe(0);
  });
  it("parses scene with tokens", () => {
    const s = SceneSchema.parse({
      id: "s1",
      name: "Battle",
      grid: { cellPx: 50, cols: 10, rows: 10 },
      tokens: [{ id: "t1", label: "Fighter", x: 100, y: 200 }],
    });
    expect(s.tokens).toHaveLength(1);
    expect(s.tokens[0].label).toBe("Fighter");
  });
});
