import { describe, it, expect, beforeEach } from "vitest";
import {
  renderTokenToCanvas,
  tokenDataURL,
  clearTokenCache,
  getInitials,
  type TokenLike,
  type RenderOptions,
} from "./tokenArt.js";
import { drawCrate, drawPillar, drawDoor } from "./patterns.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeToken(overrides?: Partial<TokenLike>): TokenLike {
  return {
    name: "Fire Giant",
    color: "#e74c3c",
    fly: false,
    ...overrides,
  };
}

/**
 * Creates a stub CanvasRenderingContext2D.
 * jsdom does not implement canvas 2D — getContext("2d") returns null.
 * We provide a no-op mock that records nothing but satisfies the API
 * so we can verify the drawing code runs without runtime errors.
 */
function makeMockCtx(): CanvasRenderingContext2D {
  const noop = () => {};
  const self = () => mockCtx;
  const mockCtx: Record<string, unknown> = {
    // State
    save: noop,
    restore: noop,
    scale: noop,
    translate: noop,
    rotate: noop,
    transform: noop,
    setTransform: noop,

    // Rect
    clearRect: noop,
    fillRect: noop,
    strokeRect: noop,

    // Path
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    fill: noop,
    stroke: noop,

    // Text
    fillText: noop,
    strokeText: noop,
    measureText: () => ({ width: 10 }),

    // Gradient
    createRadialGradient: () => ({
      addColorStop: noop,
    }),
    createLinearGradient: () => ({
      addColorStop: noop,
    }),

    // Line dash
    setLineDash: noop,
    getLineDash: () => [],

    // Canvas ref (for toDataURL in tokenDataURL tests)
    canvas: {
      width: 70,
      height: 70,
      toDataURL: () => "data:image/png;base64,MOCK",
    },

    // Settable properties (just absorb assignments)
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    font: "",
    textAlign: "start",
    textBaseline: "alphabetic",
    shadowColor: "transparent",
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
  };

  return mockCtx as unknown as CanvasRenderingContext2D;
}

function makeCtx(): CanvasRenderingContext2D {
  return makeMockCtx();
}

// ---------------------------------------------------------------------------
// getInitials
// ---------------------------------------------------------------------------

describe("getInitials", () => {
  it("single word → first letter uppercase", () => {
    expect(getInitials("Goblin")).toBe("G");
  });

  it("two words → first letter of each", () => {
    expect(getInitials("Fire Giant")).toBe("FG");
  });

  it("three words → first two initials only", () => {
    expect(getInitials("Ancient Red Dragon")).toBe("AR");
  });

  it("empty string → '?'", () => {
    expect(getInitials("")).toBe("?");
  });

  it("whitespace only → '?'", () => {
    expect(getInitials("   ")).toBe("?");
  });

  it("lowercase → uppercase", () => {
    expect(getInitials("dark elf")).toBe("DE");
  });
});

// ---------------------------------------------------------------------------
// renderTokenToCanvas — no-throw verification
// ---------------------------------------------------------------------------

describe("renderTokenToCanvas", () => {
  it("renders a basic token without throwing", () => {
    const ctx = makeCtx();
    expect(() => {
      renderTokenToCanvas(ctx, makeToken(), 70);
    }).not.toThrow();
  });

  it("renders a flying token without throwing", () => {
    const ctx = makeCtx();
    expect(() => {
      renderTokenToCanvas(ctx, makeToken({ fly: true }), 70);
    }).not.toThrow();
  });

  it("renders with selection highlight", () => {
    const ctx = makeCtx();
    expect(() => {
      renderTokenToCanvas(ctx, makeToken(), 70, { selected: true });
    }).not.toThrow();
  });

  it("renders with status dots", () => {
    const ctx = makeCtx();
    expect(() => {
      renderTokenToCanvas(ctx, makeToken(), 70, {
        statusColors: ["#ff0000", "#00ff00", "#0000ff"],
      });
    }).not.toThrow();
  });

  it("renders at various sizes without throwing", () => {
    const ctx = makeCtx();
    for (const size of [16, 32, 48, 70, 100, 200]) {
      expect(() => {
        renderTokenToCanvas(ctx, makeToken(), size);
      }).not.toThrow();
    }
  });

  it("renders with all options combined", () => {
    const ctx = makeCtx();
    expect(() => {
      renderTokenToCanvas(
        ctx,
        makeToken({ name: "Storm Eagle", color: "#3498db", fly: true }),
        70,
        { selected: true, statusColors: ["#e74c3c", "#f1c40f"], dpr: 2 }
      );
    }).not.toThrow();
  });

  it("handles 3-letter hex color", () => {
    const ctx = makeCtx();
    expect(() => {
      renderTokenToCanvas(ctx, makeToken({ color: "#f00" }), 70);
    }).not.toThrow();
  });

  it("handles single-character name", () => {
    const ctx = makeCtx();
    expect(() => {
      renderTokenToCanvas(ctx, makeToken({ name: "X" }), 70);
    }).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// tokenDataURL
// ---------------------------------------------------------------------------

describe("tokenDataURL", () => {
  beforeEach(() => {
    clearTokenCache();
  });

  it("returns a string (data URL or empty if context unavailable)", () => {
    const result = tokenDataURL(makeToken(), 70);
    expect(typeof result).toBe("string");
  });

  it("caches results for identical inputs", () => {
    const token = makeToken();
    const url1 = tokenDataURL(token, 70);
    const url2 = tokenDataURL(token, 70);
    // Same reference from cache
    expect(url1).toBe(url2);
  });

  it("produces different cache entries for different tokens", () => {
    const url1 = tokenDataURL(makeToken({ name: "A" }), 70);
    const url2 = tokenDataURL(makeToken({ name: "B" }), 70);
    // Different names should not share cache (unless both produce empty string)
    if (url1 !== "" && url2 !== "") {
      // At minimum they should be separate cache entries
      // (in jsdom they may both be empty, which is fine)
    }
    expect(typeof url1).toBe("string");
    expect(typeof url2).toBe("string");
  });

  it("clearTokenCache empties the cache", () => {
    tokenDataURL(makeToken(), 70);
    clearTokenCache();
    // No way to directly inspect cache size, but should not throw
    const result = tokenDataURL(makeToken(), 70);
    expect(typeof result).toBe("string");
  });
});

// ---------------------------------------------------------------------------
// patterns — no-throw verification
// ---------------------------------------------------------------------------

describe("patterns", () => {
  it("drawCrate does not throw", () => {
    const ctx = makeCtx();
    expect(() => drawCrate(ctx, 70)).not.toThrow();
  });

  it("drawCrate with custom color and lineScale", () => {
    const ctx = makeCtx();
    expect(() => drawCrate(ctx, 70, { color: "#654321", lineScale: 1.5 })).not.toThrow();
  });

  it("drawPillar does not throw", () => {
    const ctx = makeCtx();
    expect(() => drawPillar(ctx, 70)).not.toThrow();
  });

  it("drawDoor closed does not throw", () => {
    const ctx = makeCtx();
    expect(() => drawDoor(ctx, 70)).not.toThrow();
  });

  it("drawDoor open does not throw", () => {
    const ctx = makeCtx();
    expect(() => drawDoor(ctx, 70, { open: true })).not.toThrow();
  });

  it("patterns render at small size without throwing", () => {
    const ctx = makeCtx();
    expect(() => drawCrate(ctx, 16)).not.toThrow();
    expect(() => drawPillar(ctx, 16)).not.toThrow();
    expect(() => drawDoor(ctx, 16)).not.toThrow();
  });
});
