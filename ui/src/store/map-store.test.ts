import { describe, it, expect, beforeEach } from "vitest";
import { useMapStore } from "./map-store.js";

describe("MapStore", () => {
  beforeEach(() => {
    // Reset store state between tests
    useMapStore.setState({
      connectionState: "disconnected",
      ws: null,
      scene: null,
      sceneList: [],
      camera: { x: 0, y: 0, zoom: 1 },
      activeTool: "select",
      selectedTokenId: null,
      pings: [],
    });
  });

  describe("camera", () => {
    it("pans camera", () => {
      useMapStore.getState().panCamera(50, 100);
      const { camera } = useMapStore.getState();
      expect(camera.x).toBe(50);
      expect(camera.y).toBe(100);
    });

    it("accumulates pan", () => {
      useMapStore.getState().panCamera(10, 20);
      useMapStore.getState().panCamera(30, 40);
      const { camera } = useMapStore.getState();
      expect(camera.x).toBe(40);
      expect(camera.y).toBe(60);
    });

    it("zooms camera", () => {
      useMapStore.getState().zoomCamera(2, 0, 0);
      const { camera } = useMapStore.getState();
      expect(camera.zoom).toBe(2);
    });

    it("clamps zoom min", () => {
      useMapStore.getState().zoomCamera(0.01, 0, 0);
      const { camera } = useMapStore.getState();
      expect(camera.zoom).toBe(0.25);
    });

    it("clamps zoom max", () => {
      useMapStore.getState().zoomCamera(100, 0, 0);
      const { camera } = useMapStore.getState();
      expect(camera.zoom).toBe(4);
    });

    it("resets camera", () => {
      useMapStore.getState().panCamera(100, 200);
      useMapStore.getState().zoomCamera(2, 0, 0);
      useMapStore.getState().resetCamera();
      const { camera } = useMapStore.getState();
      expect(camera).toEqual({ x: 0, y: 0, zoom: 1 });
    });
  });

  describe("tool", () => {
    it("sets active tool", () => {
      useMapStore.getState().setTool("token_add");
      expect(useMapStore.getState().activeTool).toBe("token_add");
    });

    it("clears selection when switching tools", () => {
      useMapStore.setState({ selectedTokenId: "t1" });
      useMapStore.getState().setTool("ping");
      expect(useMapStore.getState().selectedTokenId).toBeNull();
    });
  });

  describe("selection", () => {
    it("selects and deselects token", () => {
      useMapStore.getState().selectToken("t1");
      expect(useMapStore.getState().selectedTokenId).toBe("t1");
      useMapStore.getState().selectToken(null);
      expect(useMapStore.getState().selectedTokenId).toBeNull();
    });
  });

  describe("_onMessage", () => {
    it("handles scene_list", () => {
      useMapStore.getState()._onMessage({
        type: "scene_list",
        scenes: [{ id: "s1", name: "Test" }],
      });
      expect(useMapStore.getState().sceneList).toEqual([
        { id: "s1", name: "Test" },
      ]);
    });

    it("handles scene_snapshot", () => {
      const scene = {
        id: "s1",
        name: "Test",
        grid: { cellPx: 70, cols: 20, rows: 15, color: "#2a2a2a" },
        tokens: [],
        walls: [],
        fog: { mode: "hidden" as const, revealedRects: [] },
        bgColor: "#1a1a2e",
        version: 0,
      };
      useMapStore.getState()._onMessage({ type: "scene_snapshot", scene });
      expect(useMapStore.getState().scene).toEqual(scene);
    });

    it("handles pong", () => {
      useMapStore.getState()._onMessage({
        type: "pong",
        x: 100,
        y: 200,
        sender: "u1",
      });
      const { pings } = useMapStore.getState();
      expect(pings).toHaveLength(1);
      expect(pings[0].x).toBe(100);
      expect(pings[0].sender).toBe("u1");
    });

    it("caps pings at 10", () => {
      for (let i = 0; i < 15; i++) {
        useMapStore.getState()._onMessage({
          type: "pong",
          x: i,
          y: i,
          sender: "u1",
        });
      }
      expect(useMapStore.getState().pings.length).toBeLessThanOrEqual(10);
    });
  });
});
