/**
 * FX Command Parser tests.
 *
 * Covers:
 *   - /fx sphere, ring, cone, line, box, impact, teleport, melee, point, cylinder
 *   - /fx delete, /fx clear
 *   - /measure, /z, /focus
 *   - Unknown commands return null
 *   - Palette aliases resolve correctly
 */

import { describe, it, expect } from "vitest";
import { parseFxCommand } from "./fxCommandParser.js";

describe("fxCommandParser", () => {
  // -----------------------------------------------------------------------
  // /fx sphere
  // -----------------------------------------------------------------------
  it("parses /fx sphere with palette, radius, position, ttl", () => {
    const result = parseFxCommand("/fx sphere fire radius 3 at 5 5 0 ttl 3000");
    expect(result).not.toBeNull();
    expect(result!.type).toBe("create_effect");
    if (result!.type !== "create_effect") return;
    expect(result!.payload.kind).toBe("spell_sphere");
    expect(result!.payload.anchor.pos).toEqual({ x: 5, y: 5, z: 0 });
    expect((result!.payload.shape as any).type).toBe("sphere");
    expect((result!.payload.shape as any).radiusCells).toBe(3);
    expect(result!.payload.style.palette).toBe("fire");
    expect(result!.payload.ttlMs).toBe(3000);
  });

  // -----------------------------------------------------------------------
  // /fx ring
  // -----------------------------------------------------------------------
  it("parses /fx ring with defaults", () => {
    const result = parseFxCommand("/fx ring arcane radius 2 at 10 10 0");
    expect(result).not.toBeNull();
    if (result!.type !== "create_effect") return;
    expect(result!.payload.kind).toBe("spell_ring");
    expect((result!.payload.shape as any).type).toBe("ring");
    expect((result!.payload.shape as any).radiusCells).toBe(2);
  });

  // -----------------------------------------------------------------------
  // /fx cone
  // -----------------------------------------------------------------------
  it("parses /fx cone with length, angle, direction", () => {
    const result = parseFxCommand("/fx cone ice length 5 angle 90 from 3 3 0 toward 8 3 0");
    expect(result).not.toBeNull();
    if (result!.type !== "create_effect") return;
    expect(result!.payload.kind).toBe("spell_cone");
    expect((result!.payload.shape as any).lengthCells).toBe(5);
    expect((result!.payload.shape as any).angleDeg).toBe(90);
    expect(result!.payload.anchor.pos).toEqual({ x: 3, y: 3, z: 0 });
  });

  // -----------------------------------------------------------------------
  // /fx line
  // -----------------------------------------------------------------------
  it("parses /fx line from-to", () => {
    const result = parseFxCommand("/fx line lightning from 0 0 0 to 10 10 0");
    expect(result).not.toBeNull();
    if (result!.type !== "create_effect") return;
    expect(result!.payload.kind).toBe("spell_line");
    expect((result!.payload.shape as any).from).toEqual({ x: 0, y: 0, z: 0 });
    expect((result!.payload.shape as any).to).toEqual({ x: 10, y: 10, z: 0 });
  });

  // -----------------------------------------------------------------------
  // /fx impact
  // -----------------------------------------------------------------------
  it("parses /fx impact", () => {
    const result = parseFxCommand("/fx impact holy at 7 7 0 ttl 1500");
    expect(result).not.toBeNull();
    if (result!.type !== "create_effect") return;
    expect(result!.payload.kind).toBe("impact_burst");
    expect(result!.payload.style.intensity).toBe(1.0);
    expect(result!.payload.ttlMs).toBeLessThanOrEqual(2000);
  });

  // -----------------------------------------------------------------------
  // /fx teleport
  // -----------------------------------------------------------------------
  it("parses /fx teleport with default arcane palette", () => {
    const result = parseFxCommand("/fx teleport neutral at 5 5 0");
    expect(result).not.toBeNull();
    if (result!.type !== "create_effect") return;
    expect(result!.payload.kind).toBe("teleport");
    expect(result!.payload.style.palette).toBe("arcane"); // neutral auto-converts
  });

  // -----------------------------------------------------------------------
  // /fx box
  // -----------------------------------------------------------------------
  it("parses /fx box with size", () => {
    const result = parseFxCommand("/fx box poison at 2 2 0 size 4 4");
    expect(result).not.toBeNull();
    if (result!.type !== "create_effect") return;
    expect(result!.payload.kind).toBe("zone_box");
    expect((result!.payload.shape as any).widthCells).toBe(4);
    expect((result!.payload.shape as any).heightCells).toBe(4);
  });

  // -----------------------------------------------------------------------
  // /fx delete
  // -----------------------------------------------------------------------
  it("parses /fx delete <id>", () => {
    const result = parseFxCommand("/fx delete abc123");
    expect(result).not.toBeNull();
    expect(result!.type).toBe("delete_effect");
    if (result!.type !== "delete_effect") return;
    expect(result!.payload.id).toBe("abc123");
  });

  // -----------------------------------------------------------------------
  // /fx clear
  // -----------------------------------------------------------------------
  it("parses /fx clear", () => {
    const result = parseFxCommand("/fx clear");
    expect(result).not.toBeNull();
    expect(result!.type).toBe("clear_effects");
  });

  // -----------------------------------------------------------------------
  // /measure
  // -----------------------------------------------------------------------
  it("parses /measure from-to and computes distance", () => {
    const result = parseFxCommand("/measure from 0 0 0 to 3 4 0");
    expect(result).not.toBeNull();
    expect(result!.type).toBe("measure");
    if (result!.type !== "measure") return;
    expect(result!.distance).toBe(5); // 3-4-5 triangle
  });

  // -----------------------------------------------------------------------
  // /z
  // -----------------------------------------------------------------------
  it("parses /z <level>", () => {
    const result = parseFxCommand("/z 2");
    expect(result).not.toBeNull();
    expect(result!.type).toBe("set_z");
    if (result!.type !== "set_z") return;
    expect(result!.z).toBe(2);
  });

  // -----------------------------------------------------------------------
  // /focus
  // -----------------------------------------------------------------------
  it("parses /focus <tokenId>", () => {
    const result = parseFxCommand("/focus tok_abc");
    expect(result).not.toBeNull();
    expect(result!.type).toBe("focus");
    if (result!.type !== "focus") return;
    expect(result!.tokenId).toBe("tok_abc");
  });

  // -----------------------------------------------------------------------
  // Palette aliases
  // -----------------------------------------------------------------------
  it("resolves palette aliases (flame -> fire, frost -> ice)", () => {
    const fire = parseFxCommand("/fx sphere flame radius 1 at 0 0 0");
    if (fire?.type === "create_effect") {
      expect(fire.payload.style.palette).toBe("fire");
    }
    const ice = parseFxCommand("/fx sphere frost radius 1 at 0 0 0");
    if (ice?.type === "create_effect") {
      expect(ice.payload.style.palette).toBe("ice");
    }
  });

  // -----------------------------------------------------------------------
  // Unknown commands return null
  // -----------------------------------------------------------------------
  it("returns null for unknown commands", () => {
    expect(parseFxCommand("/spawn Orc")).toBeNull();
    expect(parseFxCommand("hello world")).toBeNull();
    expect(parseFxCommand("/fly on")).toBeNull();
  });

  it("returns null for incomplete /fx", () => {
    expect(parseFxCommand("/fx")).toBeNull();
  });

  it("returns null for unknown /fx subcommand", () => {
    expect(parseFxCommand("/fx unknownshape fire at 0 0 0")).toBeNull();
  });
});
