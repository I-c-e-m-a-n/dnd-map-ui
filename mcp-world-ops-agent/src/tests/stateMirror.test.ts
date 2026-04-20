import { describe, it, expect, beforeEach } from "vitest";
import { StateMirror } from "../stateMirror.js";
import type { ServerEventEnvelope } from "@dnd-map/shared";

let mirror: StateMirror;

beforeEach(() => {
  mirror = new StateMirror();
});

describe("StateMirror", () => {
  describe("applyEvent — STATE_SNAPSHOT", () => {
    it("populates meta, tokens, obstacles from snapshot", () => {
      mirror.applyEvent({
        type: "STATE_SNAPSHOT",
        seq: 1,
        state: {
          id: "scene1",
          name: "Test",
          grid: { cellPx: 70, cols: 20, rows: 15, color: "#2a2a2a" },
          tokens: [
            { id: "t1", label: "Hero", x: 3, y: 4, width: 1, height: 1, color: "#e74c3c", layer: "tokens", visible: true, conditions: [] },
          ],
          walls: [],
          fog: { mode: "hidden", revealedRects: [] },
          bgColor: "#1a1a2e",
          version: 0,
          meta: { w: 20, h: 15, d: 3 },
          blocked: ["5,5,0"],
          obstacles: [
            { id: "obs1", pos: { x: 7, y: 7, z: 0 }, size: { w: 2, h: 2, d: 1 }, kind: "wall" },
          ],
        } as any,
      } as any);

      expect(mirror.meta).toEqual({ w: 20, h: 15, d: 3 });
      expect(mirror.tokens.size).toBe(1);
      expect(mirror.tokens.get("t1")?.name).toBe("Hero");
      expect(mirror.obstacles.size).toBe(1);
      expect(mirror.blocked.has("5,5,0")).toBe(true);
    });

    it("rebuilds derived caches on snapshot", () => {
      mirror.applyEvent({
        type: "STATE_SNAPSHOT",
        seq: 1,
        state: {
          id: "s", name: "s",
          grid: { cellPx: 70, cols: 10, rows: 10, color: "#000" },
          tokens: [
            { id: "t1", label: "A", x: 0, y: 0, width: 1, height: 1, color: "#000", layer: "tokens", visible: true, conditions: [], pos: { x: 2, y: 3, z: 0 } },
          ],
          walls: [], fog: { mode: "hidden", revealedRects: [] }, bgColor: "#000", version: 0,
          meta: { w: 10, h: 10, d: 1 },
          obstacles: [
            { id: "o1", pos: { x: 5, y: 5, z: 0 }, size: { w: 1, h: 1, d: 1 }, kind: "wall" },
          ],
        } as any,
      } as any);

      expect(mirror.isOccupied(2, 3, 0)).toBe(true);
      expect(mirror.isOccupied(0, 0, 0)).toBe(false);
      expect(mirror.isBlocked(5, 5, 0)).toBe(true);
      expect(mirror.isBlocked(6, 5, 0)).toBe(false);
    });
  });

  describe("applyEvent — PATCH", () => {
    it("adds a token via PATCH", () => {
      mirror.meta = { w: 10, h: 10, d: 1 };
      mirror.applyEvent({
        type: "PATCH",
        seq: 2,
        patch: [
          { op: "add", path: "/tokens/t1", value: { id: "t1", name: "New", color: "#fff", fly: false, pos: { x: 1, y: 1, z: 0 } } },
        ],
      } as any);

      expect(mirror.tokens.has("t1")).toBe(true);
      expect(mirror.isOccupied(1, 1, 0)).toBe(true);
    });

    it("removes a token via PATCH", () => {
      mirror.tokens.set("t1", { id: "t1", name: "X", color: "#000", fly: false, pos: { x: 0, y: 0, z: 0 } });

      mirror.applyEvent({
        type: "PATCH",
        seq: 3,
        patch: [
          { op: "remove", path: "/tokens/t1" },
        ],
      } as any);

      expect(mirror.tokens.has("t1")).toBe(false);
    });

    it("replaces token pos via PATCH", () => {
      mirror.tokens.set("t1", { id: "t1", name: "X", color: "#000", fly: false, pos: { x: 0, y: 0, z: 0 } });

      mirror.applyEvent({
        type: "PATCH",
        seq: 4,
        patch: [
          { op: "replace", path: "/tokens/t1/pos", value: { x: 5, y: 5, z: 0 } },
        ],
      } as any);

      expect(mirror.tokens.get("t1")?.pos).toEqual({ x: 5, y: 5, z: 0 });
    });

    it("adds/removes blocked cells via PATCH", () => {
      mirror.applyEvent({
        type: "PATCH",
        seq: 5,
        patch: [
          { op: "add", path: "/blocked/3,3,0", value: true },
        ],
      } as any);
      expect(mirror.blocked.has("3,3,0")).toBe(true);

      mirror.applyEvent({
        type: "PATCH",
        seq: 6,
        patch: [
          { op: "remove", path: "/blocked/3,3,0" },
        ],
      } as any);
      expect(mirror.blocked.has("3,3,0")).toBe(false);
    });
  });

  describe("applyEvent — domain events", () => {
    it("TOKEN_MOVED updates token position", () => {
      mirror.tokens.set("t1", { id: "t1", name: "X", color: "#000", fly: false, pos: { x: 0, y: 0, z: 0 } });

      mirror.applyEvent({
        type: "TOKEN_MOVED",
        seq: 7,
        id: "t1",
        to: { x: 3, y: 4, z: 0 },
        cause: "keys",
        jumped: false,
      } as any);

      expect(mirror.tokens.get("t1")?.pos).toEqual({ x: 3, y: 4, z: 0 });
      expect(mirror.isOccupied(3, 4, 0)).toBe(true);
      expect(mirror.isOccupied(0, 0, 0)).toBe(false);
    });

    it("OBSTACLE_CREATED adds obstacle and updates blockedCells", () => {
      mirror.meta = { w: 20, h: 20, d: 1 };
      mirror.applyEvent({
        type: "OBSTACLE_CREATED",
        seq: 8,
        obstacle: { id: "o1", pos: { x: 3, y: 3, z: 0 }, size: { w: 2, h: 1, d: 1 }, kind: "wall" },
      } as any);

      expect(mirror.obstacles.has("o1")).toBe(true);
      expect(mirror.isBlocked(3, 3, 0)).toBe(true);
      expect(mirror.isBlocked(4, 3, 0)).toBe(true);
      expect(mirror.isBlocked(5, 3, 0)).toBe(false);
    });

    it("OBSTACLE_DELETED removes obstacle and updates blockedCells", () => {
      mirror.meta = { w: 20, h: 20, d: 1 };
      mirror.obstacles.set("o1", { id: "o1", pos: { x: 3, y: 3, z: 0 }, size: { w: 1, h: 1, d: 1 }, kind: "wall" });

      mirror.applyEvent({
        type: "OBSTACLE_DELETED",
        seq: 9,
        id: "o1",
      } as any);

      expect(mirror.obstacles.has("o1")).toBe(false);
      expect(mirror.isBlocked(3, 3, 0)).toBe(false);
    });

    it("MAP_RESIZED updates meta", () => {
      mirror.applyEvent({
        type: "MAP_RESIZED",
        seq: 10,
        meta: { w: 30, h: 25, d: 5 },
      } as any);

      expect(mirror.meta).toEqual({ w: 30, h: 25, d: 5 });
    });
  });

  describe("queries", () => {
    it("inBounds checks correctly", () => {
      mirror.meta = { w: 10, h: 10, d: 2 };
      expect(mirror.inBounds(0, 0, 0)).toBe(true);
      expect(mirror.inBounds(9, 9, 1)).toBe(true);
      expect(mirror.inBounds(10, 0, 0)).toBe(false);
      expect(mirror.inBounds(-1, 0, 0)).toBe(false);
      expect(mirror.inBounds(0, 0, 2)).toBe(false);
    });

    it("redactedSnapshot returns summary", () => {
      mirror.meta = { w: 10, h: 10, d: 1 };
      mirror.tokens.set("t1", { id: "t1", name: "A", color: "#000", fly: false, pos: { x: 0, y: 0, z: 0 } });

      const snap = mirror.redactedSnapshot();
      expect(snap.meta).toEqual({ w: 10, h: 10, d: 1 });
      expect((snap.tokens as any[]).length).toBe(1);
    });
  });
});
