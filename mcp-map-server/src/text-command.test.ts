import { describe, it, expect } from "vitest";
import { parseTextCommand } from "./text-command.js";
import { GameState } from "./game-state.js";

// ---------------------------------------------------------------------------
// parseTextCommand — parser unit tests
// ---------------------------------------------------------------------------

describe("parseTextCommand", () => {
  // ----- /spawn -----------------------------------------------------------

  describe("/spawn", () => {
    it("parses /spawn Name", () => {
      const r = parseTextCommand("/spawn Orc", null);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.command.cmd).toBe("spawn");
      if (r.command.cmd !== "spawn") return;
      expect(r.command.name).toBe("Orc");
      expect(r.command.color).toMatch(/^#/);
      expect(r.command.at).toBeUndefined();
    });

    it("parses /spawn Name #color", () => {
      const r = parseTextCommand("/spawn Alice #3498db", null);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.command).toEqual(
        expect.objectContaining({ cmd: "spawn", name: "Alice", color: "#3498db" })
      );
    });

    it("parses /spawn Name #color x y z", () => {
      const r = parseTextCommand("/spawn Bob #ff0000 3 4 0", null);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.command).toEqual(
        expect.objectContaining({
          cmd: "spawn",
          name: "Bob",
          color: "#ff0000",
          at: { x: 3, y: 4, z: 0 },
        })
      );
    });

    it("parses /spawn Name x y z (no color)", () => {
      const r = parseTextCommand("/spawn Goblin 1 2 0", null);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.command.cmd).toBe("spawn");
      if (r.command.cmd !== "spawn") return;
      expect(r.command.name).toBe("Goblin");
      expect(r.command.at).toEqual({ x: 1, y: 2, z: 0 });
    });

    it("fails without name", () => {
      const r = parseTextCommand("/spawn", null);
      expect(r.ok).toBe(false);
    });
  });

  // ----- /fly -------------------------------------------------------------

  describe("/fly", () => {
    it("parses /fly on with selected token", () => {
      const r = parseTextCommand("/fly on", "t1");
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.command).toEqual({ cmd: "fly", tokenId: "t1", value: true });
    });

    it("parses /fly off with selected token", () => {
      const r = parseTextCommand("/fly off", "t1");
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.command).toEqual({ cmd: "fly", tokenId: "t1", value: false });
    });

    it("is case-insensitive", () => {
      const r = parseTextCommand("/fly ON", "t1");
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.command).toEqual({ cmd: "fly", tokenId: "t1", value: true });
    });

    it("fails without on|off", () => {
      const r = parseTextCommand("/fly", "t1");
      expect(r.ok).toBe(false);
    });

    it("fails with invalid value", () => {
      const r = parseTextCommand("/fly maybe", "t1");
      expect(r.ok).toBe(false);
    });

    it("fails without selected token", () => {
      const r = parseTextCommand("/fly on", null);
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error).toContain("No token selected");
    });
  });

  // ----- /block -----------------------------------------------------------

  describe("/block", () => {
    it("parses /block x y z", () => {
      const r = parseTextCommand("/block 3 3 0", null);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.command).toEqual({ cmd: "block", x: 3, y: 3, z: 0 });
    });

    it("fails with non-integer coordinates", () => {
      const r = parseTextCommand("/block 1.5 2 0", null);
      expect(r.ok).toBe(false);
    });

    it("fails with missing coordinates", () => {
      const r = parseTextCommand("/block 3 3", null);
      expect(r.ok).toBe(false);
    });
  });

  // ----- /unblock ---------------------------------------------------------

  describe("/unblock", () => {
    it("parses /unblock x y z", () => {
      const r = parseTextCommand("/unblock 3 3 0", null);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.command).toEqual({ cmd: "unblock", x: 3, y: 3, z: 0 });
    });

    it("fails with missing coordinates", () => {
      const r = parseTextCommand("/unblock", null);
      expect(r.ok).toBe(false);
    });
  });

  // ----- /tp --------------------------------------------------------------

  describe("/tp", () => {
    it("parses /tp x y z with selected token", () => {
      const r = parseTextCommand("/tp 5 5 1", "t1");
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.command).toEqual({ cmd: "tp", tokenId: "t1", x: 5, y: 5, z: 1 });
    });

    it("fails without selected token", () => {
      const r = parseTextCommand("/tp 5 5 0", null);
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error).toContain("No token selected");
    });

    it("parses /tp TokenName as tp_near", () => {
      const r = parseTextCommand("/tp Ranger", "t1");
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.command).toEqual({ cmd: "tp_near", tokenId: "t1", targetName: "Ranger" });
    });

    it("single numeric arg is treated as token name (tp_near)", () => {
      const r = parseTextCommand("/tp 5", "t1");
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.command).toEqual({ cmd: "tp_near", tokenId: "t1", targetName: "5" });
    });

    it("fails with two non-coordinate args", () => {
      const r = parseTextCommand("/tp Ranger extra", "t1");
      expect(r.ok).toBe(false);
    });

    it("fails with no arguments", () => {
      const r = parseTextCommand("/tp", "t1");
      expect(r.ok).toBe(false);
    });
  });

  // ----- General ----------------------------------------------------------

  describe("general", () => {
    it("rejects non-slash input", () => {
      const r = parseTextCommand("hello world", null);
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error).toContain("must start with /");
    });

    it("rejects unknown command", () => {
      const r = parseTextCommand("/dance", null);
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error).toContain("Unknown command");
    });

    it("trims leading/trailing whitespace", () => {
      const r = parseTextCommand("  /block 1 2 0  ", null);
      expect(r.ok).toBe(true);
    });

    it("handles extra whitespace between args", () => {
      const r = parseTextCommand("/block  1  2  0", null);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.command).toEqual({ cmd: "block", x: 1, y: 2, z: 0 });
    });
  });
});

// ---------------------------------------------------------------------------
// GameState — teleportToken & setTokenFly
// ---------------------------------------------------------------------------

describe("GameState extensions", () => {
  describe("teleportToken", () => {
    it("teleports a token to a non-adjacent cell", () => {
      const g = new GameState(10, 10, 3);
      const spawn = g.spawnToken({ name: "A", color: "#f00", at: { x: 0, y: 0, z: 0 } });
      expect(spawn.accepted).toBe(true);
      if (!spawn.accepted) return;
      const id = spawn.token!.id;

      const r = g.teleportToken(id, { x: 9, y: 9, z: 2 });
      expect(r.accepted).toBe(true);

      const token = g.tokens.get(id)!;
      expect(token.pos).toEqual({ x: 9, y: 9, z: 2 });
    });

    it("rejects teleport to out of bounds", () => {
      const g = new GameState(10, 10, 1);
      const spawn = g.spawnToken({ name: "A", color: "#f00" });
      expect(spawn.accepted).toBe(true);
      if (!spawn.accepted) return;

      const r = g.teleportToken(spawn.token!.id, { x: 99, y: 0, z: 0 });
      expect(r.accepted).toBe(false);
      if (r.accepted) return;
      expect(r.reason).toBe("MOVE_OUT_OF_BOUNDS");
    });

    it("rejects teleport to blocked cell", () => {
      const g = new GameState(10, 10, 1);
      g.createBlock(5, 5, 0);
      const spawn = g.spawnToken({ name: "A", color: "#f00" });
      expect(spawn.accepted).toBe(true);
      if (!spawn.accepted) return;

      const r = g.teleportToken(spawn.token!.id, { x: 5, y: 5, z: 0 });
      expect(r.accepted).toBe(false);
      if (r.accepted) return;
      expect(r.reason).toBe("MOVE_BLOCKED");
    });

    it("rejects teleport to occupied cell", () => {
      const g = new GameState(10, 10, 1);
      g.spawnToken({ name: "A", color: "#f00", at: { x: 5, y: 5 } });
      const spawn2 = g.spawnToken({ name: "B", color: "#00f", at: { x: 0, y: 0 } });
      expect(spawn2.accepted).toBe(true);
      if (!spawn2.accepted) return;

      const r = g.teleportToken(spawn2.token!.id, { x: 5, y: 5, z: 0 });
      expect(r.accepted).toBe(false);
      if (r.accepted) return;
      expect(r.reason).toBe("MOVE_OCCUPIED");
    });

    it("rejects teleport of nonexistent token", () => {
      const g = new GameState(10, 10, 1);
      const r = g.teleportToken("nope", { x: 0, y: 0, z: 0 });
      expect(r.accepted).toBe(false);
      if (r.accepted) return;
      expect(r.reason).toBe("TOKEN_NOT_FOUND");
    });
  });

  describe("setTokenFly", () => {
    it("enables fly on a token", () => {
      const g = new GameState(10, 10, 1);
      const spawn = g.spawnToken({ name: "A", color: "#f00" });
      expect(spawn.accepted).toBe(true);
      if (!spawn.accepted) return;
      const id = spawn.token!.id;

      expect(g.tokens.get(id)!.fly).toBe(false);

      const r = g.setTokenFly(id, true);
      expect(r.accepted).toBe(true);
      expect(g.tokens.get(id)!.fly).toBe(true);
    });

    it("disables fly on a token", () => {
      const g = new GameState(10, 10, 1);
      const spawn = g.spawnToken({ name: "A", color: "#f00", fly: true });
      expect(spawn.accepted).toBe(true);
      if (!spawn.accepted) return;
      const id = spawn.token!.id;

      const r = g.setTokenFly(id, false);
      expect(r.accepted).toBe(true);
      expect(g.tokens.get(id)!.fly).toBe(false);
    });

    it("rejects for nonexistent token", () => {
      const g = new GameState(10, 10, 1);
      const r = g.setTokenFly("nope", true);
      expect(r.accepted).toBe(false);
      if (r.accepted) return;
      expect(r.reason).toBe("TOKEN_NOT_FOUND");
    });
  });
});
