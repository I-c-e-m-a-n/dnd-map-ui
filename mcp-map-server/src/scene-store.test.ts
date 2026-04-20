import { describe, it, expect, beforeEach } from "vitest";
import { SceneStore } from "./scene-store.js";

describe("SceneStore", () => {
  let store: SceneStore;

  beforeEach(() => {
    store = new SceneStore();
  });

  describe("scene CRUD", () => {
    it("creates and retrieves a scene", () => {
      const scene = store.create("Test");
      expect(scene.name).toBe("Test");
      expect(store.get(scene.id)).toBe(scene);
    });

    it("lists all scenes", () => {
      store.create("A");
      store.create("B");
      expect(store.list()).toHaveLength(2);
    });

    it("returns undefined for unknown scene", () => {
      expect(store.get("nonexistent")).toBeUndefined();
    });
  });

  describe("token mutations", () => {
    it("adds a token and bumps version", () => {
      const scene = store.create("Test");
      const v0 = scene.version;
      const token = store.addToken(scene.id, {
        label: "Orc",
        x: 70,
        y: 70,
        width: 1,
        height: 1,
        color: "#e74c3c",
        layer: "tokens",
        visible: true,
        conditions: [],
      });
      expect(token).not.toBeNull();
      expect(token!.id).toBeTruthy();
      expect(scene.tokens).toHaveLength(1);
      expect(scene.version).toBe(v0 + 1);
    });

    it("moves a token", () => {
      const scene = store.create("Test");
      const token = store.addToken(scene.id, {
        label: "Orc",
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        color: "#e74c3c",
        layer: "tokens",
        visible: true,
        conditions: [],
      });
      const ok = store.moveToken(scene.id, token!.id, 140, 280);
      expect(ok).toBe(true);
      expect(token!.x).toBe(140);
      expect(token!.y).toBe(280);
    });

    it("removes a token", () => {
      const scene = store.create("Test");
      const token = store.addToken(scene.id, {
        label: "X",
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        color: "#e74c3c",
        layer: "tokens",
        visible: true,
        conditions: [],
      });
      expect(store.removeToken(scene.id, token!.id)).toBe(true);
      expect(scene.tokens).toHaveLength(0);
    });

    it("returns false for nonexistent token move", () => {
      const scene = store.create("Test");
      expect(store.moveToken(scene.id, "nope", 0, 0)).toBe(false);
    });

    it("returns null when adding token to nonexistent scene", () => {
      expect(
        store.addToken("nope", {
          label: "X",
          x: 0,
          y: 0,
          width: 1,
          height: 1,
          color: "#e74c3c",
          layer: "tokens",
          visible: true,
          conditions: [],
        })
      ).toBeNull();
    });
  });

  describe("wall mutations", () => {
    it("adds and removes a wall", () => {
      const scene = store.create("Test");
      const wall = store.addWall(scene.id, {
        x1: 0,
        y1: 0,
        x2: 70,
        y2: 0,
        wallType: "wall",
        blocksVision: true,
        blocksMovement: true,
        doorOpen: false,
      });
      expect(wall).not.toBeNull();
      expect(scene.walls).toHaveLength(1);
      expect(store.removeWall(scene.id, wall!.id)).toBe(true);
      expect(scene.walls).toHaveLength(0);
    });
  });

  describe("fog mutations", () => {
    it("reveals and hides fog", () => {
      const scene = store.create("Test");
      const rect = { x: 0, y: 0, w: 140, h: 140 };
      expect(store.revealFog(scene.id, rect)).toBe(true);
      expect(scene.fog.revealedRects).toHaveLength(1);
      expect(store.hideFog(scene.id, rect)).toBe(true);
      expect(scene.fog.revealedRects).toHaveLength(0);
    });
  });

  describe("seedDemo", () => {
    it("creates a scene with tokens and walls", () => {
      const scene = store.seedDemo();
      expect(scene.name).toBe("Demo Encounter");
      expect(scene.tokens.length).toBeGreaterThanOrEqual(4);
      expect(scene.walls.length).toBeGreaterThanOrEqual(1);
    });
  });
});
