import { nanoid } from "nanoid";
import type { Scene, Token, Wall, FogRect } from "@dnd-map/shared";

/**
 * In-memory authoritative scene store.
 * Each mutation bumps the scene version.
 */
export class SceneStore {
  private scenes = new Map<string, Scene>();

  // -------------------------------------------------------------------
  // Scene CRUD
  // -------------------------------------------------------------------

  list(): Scene[] {
    return [...this.scenes.values()];
  }

  get(id: string): Scene | undefined {
    return this.scenes.get(id);
  }

  create(name: string, opts?: Partial<Pick<Scene, "grid" | "bgColor">>): Scene {
    const scene: Scene = {
      id: nanoid(12),
      name,
      grid: {
        cellPx: opts?.grid?.cellPx ?? 70,
        cols: opts?.grid?.cols ?? 20,
        rows: opts?.grid?.rows ?? 15,
        color: opts?.grid?.color ?? "#2a2a2a",
      },
      tokens: [],
      walls: [],
      fog: { mode: "hidden", revealedRects: [] },
      bgColor: opts?.bgColor ?? "#1a1a2e",
      version: 0,
    };
    this.scenes.set(scene.id, scene);
    return scene;
  }

  // -------------------------------------------------------------------
  // Token mutations
  // -------------------------------------------------------------------

  addToken(sceneId: string, data: Omit<Token, "id">): Token | null {
    const scene = this.scenes.get(sceneId);
    if (!scene) return null;
    const token: Token = { ...data, id: nanoid(12) };
    scene.tokens.push(token);
    scene.version++;
    return token;
  }

  moveToken(sceneId: string, tokenId: string, x: number, y: number): boolean {
    const scene = this.scenes.get(sceneId);
    if (!scene) return false;
    const token = scene.tokens.find((t) => t.id === tokenId);
    if (!token) return false;
    token.x = x;
    token.y = y;
    scene.version++;
    return true;
  }

  removeToken(sceneId: string, tokenId: string): boolean {
    const scene = this.scenes.get(sceneId);
    if (!scene) return false;
    const idx = scene.tokens.findIndex((t) => t.id === tokenId);
    if (idx === -1) return false;
    scene.tokens.splice(idx, 1);
    scene.version++;
    return true;
  }

  // -------------------------------------------------------------------
  // Wall mutations
  // -------------------------------------------------------------------

  addWall(sceneId: string, data: Omit<Wall, "id">): Wall | null {
    const scene = this.scenes.get(sceneId);
    if (!scene) return null;
    const wall: Wall = { ...data, id: nanoid(12) };
    scene.walls.push(wall);
    scene.version++;
    return wall;
  }

  removeWall(sceneId: string, wallId: string): boolean {
    const scene = this.scenes.get(sceneId);
    if (!scene) return false;
    const idx = scene.walls.findIndex((w) => w.id === wallId);
    if (idx === -1) return false;
    scene.walls.splice(idx, 1);
    scene.version++;
    return true;
  }

  // -------------------------------------------------------------------
  // Fog mutations
  // -------------------------------------------------------------------

  revealFog(sceneId: string, rect: FogRect): boolean {
    const scene = this.scenes.get(sceneId);
    if (!scene) return false;
    scene.fog.revealedRects.push(rect);
    scene.version++;
    return true;
  }

  hideFog(sceneId: string, rect: FogRect): boolean {
    const scene = this.scenes.get(sceneId);
    if (!scene) return false;
    scene.fog.revealedRects = scene.fog.revealedRects.filter(
      (r) => !(r.x === rect.x && r.y === rect.y && r.w === rect.w && r.h === rect.h)
    );
    scene.version++;
    return true;
  }

  // -------------------------------------------------------------------
  // Seed demo scene
  // -------------------------------------------------------------------

  seedDemo(): Scene {
    const scene = this.create("Demo Encounter", {
      grid: { cellPx: 70, cols: 20, rows: 15, color: "#2a2a2a" },
    });
    this.addToken(scene.id, {
      label: "Fighter",
      x: 350,
      y: 490,
      width: 1,
      height: 1,
      color: "#3498db",
      layer: "tokens",
      visible: true,
      conditions: [],
    });
    this.addToken(scene.id, {
      label: "Rogue",
      x: 420,
      y: 560,
      width: 1,
      height: 1,
      color: "#2ecc71",
      layer: "tokens",
      visible: true,
      conditions: [],
    });
    this.addToken(scene.id, {
      label: "Goblin A",
      x: 840,
      y: 350,
      width: 1,
      height: 1,
      color: "#e74c3c",
      layer: "tokens",
      visible: true,
      conditions: [],
    });
    this.addToken(scene.id, {
      label: "Goblin B",
      x: 910,
      y: 490,
      width: 1,
      height: 1,
      color: "#e74c3c",
      layer: "tokens",
      visible: true,
      conditions: [],
    });
    this.addWall(scene.id, {
      x1: 700,
      y1: 280,
      x2: 700,
      y2: 630,
      wallType: "wall",
      blocksVision: true,
      blocksMovement: true,
      doorOpen: false,
    });
    return scene;
  }
}
