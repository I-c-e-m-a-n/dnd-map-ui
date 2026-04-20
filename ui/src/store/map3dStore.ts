/**
 * map3dStore — Zustand store for the 3D grid map UI.
 *
 * State slices:
 *   meta       — grid dimensions, current z-slice, rendering config
 *   tokens     — authoritative token map (byId), render order, selection
 *   blocked    — set of blocked cell keys ("x,y,z")
 *   terrain    — Uint8Array (w*h*d), 0=default, decoded from base64 snapshot
 *   fog        — Uint8Array (w*h*d), 0=hidden 1=revealed
 *   obstacles  — Record<id, Obstacle>
 *   pings      — transient ping markers from other players
 *   ui         — hover cell, active tool, toasts, connection status, pending ops
 *
 * Optimistic moves:
 *   optimisticMove(tokenId, to, opId) immediately updates the token position
 *   and records the previous position keyed by opId.
 *   - On ACK accepted: finalizeMove(opId) removes the pending entry.
 *   - On ACK rejected: revertMove(opId) restores the previous position.
 *   - On authoritative PATCH that replaces the token's position:
 *     the pending entry is cleared and the authoritative value wins.
 *   Race safety: revertMove only reverts if the opId still matches
 *   the current pending move for that token. If a newer optimistic move
 *   has overwritten it, the stale revert is a no-op.
 */

import { create } from "zustand";
import type { PatchOp } from "@dnd-map/shared";
import {
  SparseChunkMap,
  decodeChunk,
  type ChunkDims,
} from "@dnd-map/shared";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Canonical token shape enum — procedural meshes, no external assets.
 *  Grouped: Primitives, Humanoid Variants, Creature Types, Animals,
 *  Monster Body Plans, Utility Tokens. */
export type TokenShape =
  // --- Primitives ---
  | "cylinder" | "cube"
  // --- Humanoid Variants ---
  | "humanoid" | "biped" | "armored" | "robed" | "archer" | "assassin" | "brute"
  // --- Creature Types (D&D Bestiary) ---
  | "aberration" | "beast" | "celestial" | "construct" | "dragon"
  | "elemental" | "fey" | "fiend" | "giant" | "monstrosity" | "ooze" | "plant" | "undead"
  // --- Animals ---
  | "quadruped" | "bird" | "serpent" | "canine" | "feline" | "ursine" | "equine" | "bovine" | "simian" | "rodent"
  // --- Monster Body Plans ---
  | "insectoid" | "arachnid" | "crustacean" | "aquatic" | "amphibian"
  | "avian_humanoid" | "reptilian_humanoid" | "worm" | "slug" | "tentacled"
  | "multiheaded" | "winged" | "centaur" | "drider" | "golem" | "plant_treant"
  // --- Utility Tokens ---
  | "pc_marker" | "npc_marker" | "summon_minion" | "familiar" | "mount_vehicle"
  | "boss_legendary" | "objective_loot" | "trap_hazard" | "portal_pad" | "spawn_point";

export const TOKEN_SHAPES: TokenShape[] = [
  "cylinder", "cube",
  "humanoid", "biped", "armored", "robed", "archer", "assassin", "brute",
  "aberration", "beast", "celestial", "construct", "dragon",
  "elemental", "fey", "fiend", "giant", "monstrosity", "ooze", "plant", "undead",
  "quadruped", "bird", "serpent", "canine", "feline", "ursine", "equine", "bovine", "simian", "rodent",
  "insectoid", "arachnid", "crustacean", "aquatic", "amphibian",
  "avian_humanoid", "reptilian_humanoid", "worm", "slug", "tentacled",
  "multiheaded", "winged", "centaur", "drider", "golem", "plant_treant",
  "pc_marker", "npc_marker", "summon_minion", "familiar", "mount_vehicle",
  "boss_legendary", "objective_loot", "trap_hazard", "portal_pad", "spawn_point",
];

export interface MapToken {
  id: string;
  name: string;
  color: string;
  fly: boolean;
  pos: Vec3;
  /** Size in feet. Default 5 (Medium). Tiny=2.5, Small/Medium=5, Large=10, Huge=15, Gargantuan=20+. */
  sizeFt?: number;
  /** Visual shape preset. Default "cylinder". */
  shape?: TokenShape;
  /** Jump level. Allows traversing terrain stacks up to this many layers. Default 0. */
  jump?: number;
}

export interface MapMeta {
  w: number;
  h: number;
  d: number;
}

export interface Obstacle {
  id: string;
  pos: Vec3;
  size: { w: number; h: number; d: number };
  kind: string;
}

export interface PingMarker {
  id: number;
  at: Vec3;
  style: "default" | "danger" | "info";
  by?: string;
  ts: number;
}

// ---------------------------------------------------------------------------
// Effect entity (mirrors server Effect, stored by id)
// ---------------------------------------------------------------------------

export interface EffectAnchor {
  type: "world" | "token";
  pos?: Vec3;
  tokenId?: string;
}

export interface EffectShape {
  type: "point" | "line" | "cone" | "sphere" | "box" | "ring" | "cylinder" | "custom_poly";
  radiusCells?: number;
  lengthCells?: number;
  angleDeg?: number;
  heightCells?: number;
  widthCells?: number;
  from?: Vec3;
  to?: Vec3;
  direction?: { dx: number; dy: number };
  points?: { x: number; y: number }[];
}

export interface EffectStyle {
  palette: string;
  intensity: number;
  opacity: number;
  stroke?: number;
  glow?: number;
  additive?: boolean;
  label?: string;
}

export interface EffectTiming {
  createdAtServerMs: number;
  ttlMs: number;
  phase?: "cast" | "travel" | "impact" | "linger";
}

export interface EffectFlags {
  blocksVision?: boolean;
  occludes?: boolean;
}

export interface MapEffect {
  id: string;
  kind: string;
  ownerId?: string;
  anchor: EffectAnchor;
  shape: EffectShape;
  style: EffectStyle;
  timing: EffectTiming;
  flags?: EffectFlags;
}

// ---------------------------------------------------------------------------
// Timeline log entry (last N events for the event log panel)
// ---------------------------------------------------------------------------

export interface TimelineEntry {
  id: number;
  ts: number;
  kind: string;
  summary: string;
}

export type ActiveTool =
  | "select"
  | "token_add"
  | "spawn"
  | "ping"
  | "block"
  | "terrain"
  | "fog"
  | "obstacle_add"
  | "obstacle_edit"
  | "fx_place"
  | "fx_sphere"
  | "fx_cone"
  | "fx_ring"
  | "fx_line"
  | "fx_impact"
  | "fx_teleport"
  | "fx_clear";

// ---------------------------------------------------------------------------
// FX Collision notification
// ---------------------------------------------------------------------------

export interface FxCollisionNote {
  id: number;
  tokenName: string;
  effectKind: string;
  palette: string;
  ts: number;
}

export type ToastType = "info" | "warn" | "error";

export interface Toast {
  id: number;
  type: ToastType;
  message: string;
  ts: number;
}

export type ConnectionStatus = "disconnected" | "connecting" | "connected" | "reconnecting" | "error";

// ---------------------------------------------------------------------------
// Camera Settings — persisted to localStorage
// ---------------------------------------------------------------------------

export interface CameraSettings {
  /** Mouse sensitivity multiplier (0.1 – 3.0). Default 1.0. */
  sensitivity: number;
  /** Invert Y axis for mouse look. Default false. */
  invertY: boolean;
  /** Flythrough base speed in cells/sec (1 – 30). Default 8. */
  flythroughSpeed: number;
  /** Flythrough Shift boost multiplier (1 – 10). Default 3. */
  flythroughBoost: number;
  /** Orbit zoom speed multiplier (0.5 – 5.0). Default 1.0. */
  orbitZoomSpeed: number;
  /** Orbit pan speed multiplier (0.5 – 5.0). Default 1.0. */
  orbitPanSpeed: number;
}

const CAMERA_SETTINGS_KEY = "dnd_map_camera_settings";

export const DEFAULT_CAMERA_SETTINGS: CameraSettings = {
  sensitivity: 1.0,
  invertY: false,
  flythroughSpeed: 8,
  flythroughBoost: 3,
  orbitZoomSpeed: 1.0,
  orbitPanSpeed: 1.0,
};

function loadCameraSettings(): CameraSettings {
  try {
    const raw = localStorage.getItem(CAMERA_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_CAMERA_SETTINGS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_CAMERA_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_CAMERA_SETTINGS };
  }
}

function saveCameraSettings(settings: CameraSettings): void {
  try {
    localStorage.setItem(CAMERA_SETTINGS_KEY, JSON.stringify(settings));
  } catch { /* localStorage may be unavailable in tests */ }
}

// ---------------------------------------------------------------------------
// Condition notice (from server NOTICE events)
// ---------------------------------------------------------------------------

export interface ConditionNotice {
  id: number;
  tokenId: string;
  tokenName: string;
  conditionId: string;
  conditionLabel: string;
  severity: "info" | "warning" | "danger";
  message: string;
  at: Vec3;
  ts: number;
}

const MAX_NOTICES = 50;
let _noticeId = 0;

export interface PendingMove {
  opId: string;
  tokenId: string;
  from: Vec3;
}

// ---------------------------------------------------------------------------
// Snapshot format (matches server's GameState.snapshot())
// ---------------------------------------------------------------------------

export interface EncodedChunkEntry {
  cx: number;
  cy: number;
  cz: number;
  enc: string;
  b64: string;
}

export interface GameSnapshot {
  meta: MapMeta;
  tokens: MapToken[];
  blocked: string[];
  obstacles?: Obstacle[];
  terrainB64?: string;
  fogB64?: string;
  effects?: MapEffect[];
  customTerrainColors?: Record<number, string>;
  /** Chunk dimensions. Present when using chunked format. */
  chunkMeta?: ChunkDims;
  /** Encoded terrain chunks. Present when using chunked format. */
  terrainChunks?: EncodedChunkEntry[];
  /** Encoded fog chunks. Present when using chunked format. */
  fogChunks?: EncodedChunkEntry[];
}

// ---------------------------------------------------------------------------
// Terrain/Fog update entries (from TERRAIN_PATCH / FOG_PATCH events)
// ---------------------------------------------------------------------------

export interface TerrainUpdateEntry {
  x: number;
  y: number;
  terrainType: number;
}

export interface FogUpdateEntry {
  x: number;
  y: number;
  visible: boolean;
}

// ---------------------------------------------------------------------------
// Store interface
// ---------------------------------------------------------------------------

export interface Map3dState {
  // -- Meta slice -----------------------------------------------------------
  meta: MapMeta;
  zSlice: number;
  cellSizePx: number;
  gridOn: boolean;

  // -- Tokens slice ---------------------------------------------------------
  byId: Record<string, MapToken>;
  order: string[];
  selectedId: string | null;

  // -- Blocked slice --------------------------------------------------------
  blocked: Set<string>;

  // -- Terrain/Fog slice ----------------------------------------------------
  terrain: Uint8Array;
  fog: Uint8Array;
  /** Monotonic counter incremented on every terrain mutation. Used to trigger re-renders without cloning the array. */
  terrainVersion: number;
  /** Monotonic counter incremented on every fog mutation. */
  fogVersion: number;

  // -- Obstacles slice ------------------------------------------------------
  obstacles: Record<string, Obstacle>;
  selectedObstacleId: string | null;

  // -- Block selection -------------------------------------------------------
  selectedBlockKey: string | null;

  // -- Custom terrain colors -------------------------------------------------
  customTerrainColors: Record<number, string>;
  recentTerrainColors: string[];

  // -- Pings slice ----------------------------------------------------------
  pings: PingMarker[];

  // -- Effects slice --------------------------------------------------------
  effects: Record<string, MapEffect>;

  // -- Timeline log ---------------------------------------------------------
  timeline: TimelineEntry[];

  // -- Spawn config ----------------------------------------------------------
  spawnName: string;
  spawnColor: string;
  spawnShape: TokenShape;

  // -- FX collision notifications --------------------------------------------
  fxCollisions: FxCollisionNote[];

  // -- Condition notices (from NOTICE server events) --------------------------
  notices: ConditionNotice[];

  // -- UI slice -------------------------------------------------------------
  hoverCell: Vec3 | null;
  activeTool: ActiveTool;
  selectedTerrainType: number;
  brushSize: number;
  fogReveal: boolean;
  jumpHeight: number;
  showAllLayers: boolean;
  cameraMode: "orbit" | "first_person" | "free";
  cameraYaw: number;
  viewMode: "dm" | "player";
  terrainOpacity: Record<number, number>;
  selectedPresetId: string | null;
  stampRotation: number;
  cameraSettings: CameraSettings;
  toasts: Toast[];
  connectionStatus: ConnectionStatus;
  lastError: string | null;
  pendingMoves: Map<string, PendingMove>;

  // -- Actions --------------------------------------------------------------
  applySnapshot: (snapshot: GameSnapshot) => void;
  applyPatch: (ops: PatchOp[]) => void;

  applyTerrainPatch: (z: number, updates: TerrainUpdateEntry[]) => void;
  applyFogPatch: (z: number, updates: FogUpdateEntry[]) => void;
  applyObstacleCreated: (obstacle: Obstacle) => void;
  applyObstacleUpdated: (obstacle: Obstacle) => void;
  applyObstacleDeleted: (id: string) => void;
  applyMapResized: (meta: MapMeta) => void;
  addPing: (at: Vec3, style: "default" | "danger" | "info", by?: string) => void;

  applyEffectCreated: (effect: MapEffect) => void;
  applyEffectUpdated: (effect: MapEffect) => void;
  applyEffectDeleted: (id: string) => void;

  appendTimeline: (kind: string, summary: string) => void;

  selectToken: (id: string | null) => void;
  selectObstacle: (id: string | null) => void;
  selectBlock: (key: string | null) => void;
  addRecentTerrainColor: (hex: string) => void;
  setCustomTerrainColors: (colors: Record<number, string>) => void;
  setHoverCell: (cell: Vec3 | null) => void;
  setZ: (z: number) => void;
  setCellSize: (px: number) => void;
  toggleGrid: () => void;
  setActiveTool: (tool: ActiveTool) => void;
  setSelectedTerrainType: (t: number) => void;
  setBrushSize: (size: number) => void;
  setFogReveal: (reveal: boolean) => void;
  setJumpHeight: (h: number) => void;
  toggleAllLayers: () => void;
  setCameraMode: (mode: "orbit" | "first_person" | "free") => void;
  setCameraYaw: (yaw: number) => void;
  setViewMode: (mode: "dm" | "player") => void;
  setTerrainOpacity: (terrainType: number, opacity: number) => void;
  setSelectedPreset: (id: string | null) => void;
  setStampRotation: (rotation: number) => void;
  setCameraSettings: (patch: Partial<CameraSettings>) => void;
  setSpawnName: (name: string) => void;
  setSpawnColor: (color: string) => void;
  setSpawnShape: (shape: TokenShape) => void;
  addFxCollision: (note: FxCollisionNote) => void;
  dismissFxCollision: (id: number) => void;
  setConnectionStatus: (status: ConnectionStatus, error?: string) => void;

  optimisticMove: (tokenId: string, to: Vec3, opId: string) => void;
  finalizeMove: (opId: string) => void;
  revertMove: (opId: string) => void;

  showToast: (type: ToastType, message: string) => void;
  dismissToast: (id: number) => void;

  addNotice: (notice: Omit<ConditionNotice, "id" | "ts">) => void;
  dismissNotice: (id: number) => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let _toastId = 0;
let _pingId = 0;
let _timelineId = 0;
const PING_LIFETIME_MS = 3000;
const MAX_TIMELINE_ENTRIES = 30;

export function cellKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

/** Flat index into w*h*d arrays (z-slices contiguous). */
export function idx(x: number, y: number, z: number, w: number, h: number): number {
  return x + y * w + z * w * h;
}

/** Decode base64-encoded Uint8Array (terrain/fog snapshot data). */
export function decodeBase64ToU8(b64: string): Uint8Array {
  const binary = atob(b64);
  const u8 = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    u8[i] = binary.charCodeAt(i);
  }
  return u8;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useMap3dStore = create<Map3dState>((set, get) => ({
  // -- Meta -----------------------------------------------------------------
  meta: { w: 0, h: 0, d: 0 },
  zSlice: 0,
  cellSizePx: 70,
  gridOn: true,

  // -- Tokens ---------------------------------------------------------------
  byId: {},
  order: [],
  selectedId: null,

  // -- Blocked --------------------------------------------------------------
  blocked: new Set<string>(),

  // -- Terrain/Fog ----------------------------------------------------------
  terrain: new Uint8Array(0),
  fog: new Uint8Array(0),
  terrainVersion: 0,
  fogVersion: 0,

  // -- Obstacles ------------------------------------------------------------
  obstacles: {},
  selectedObstacleId: null,

  // -- Block selection ------------------------------------------------------
  selectedBlockKey: null,

  // -- Custom terrain colors ------------------------------------------------
  customTerrainColors: {},
  recentTerrainColors: [],

  // -- Pings ----------------------------------------------------------------
  pings: [],

  // -- Effects --------------------------------------------------------------
  effects: {},

  // -- Timeline -------------------------------------------------------------
  timeline: [],

  // -- Spawn config ----------------------------------------------------------
  spawnName: "Token",
  spawnColor: "#e74c3c",
  spawnShape: "cylinder" as TokenShape,

  // -- FX collision notifications --------------------------------------------
  fxCollisions: [],

  // -- Condition notices ----------------------------------------------------
  notices: [],

  // -- UI -------------------------------------------------------------------
  hoverCell: null,
  activeTool: "select",
  selectedTerrainType: 1,
  brushSize: 1,
  fogReveal: true,
  jumpHeight: 0,
  showAllLayers: false,
  cameraMode: "orbit" as "orbit" | "first_person" | "free",
  cameraYaw: 0,
  viewMode: "dm" as "dm" | "player",
  terrainOpacity: {} as Record<number, number>,
  selectedPresetId: null as string | null,
  stampRotation: 0,
  cameraSettings: loadCameraSettings(),
  toasts: [],
  connectionStatus: "disconnected",
  lastError: null,
  pendingMoves: new Map<string, PendingMove>(),

  // -----------------------------------------------------------------------
  // applySnapshot — full state replacement from server STATE_SNAPSHOT
  // -----------------------------------------------------------------------
  applySnapshot(snapshot: GameSnapshot) {
    const byId: Record<string, MapToken> = {};
    const order: string[] = [];
    for (const t of snapshot.tokens) {
      byId[t.id] = { ...t, pos: { ...t.pos }, sizeFt: t.sizeFt ?? 5 };
      order.push(t.id);
    }

    const blocked = new Set<string>(snapshot.blocked);

    // Decode terrain and fog: prefer chunked format if present, fall back to dense base64
    const vol = snapshot.meta.w * snapshot.meta.h * snapshot.meta.d;
    let terrain: Uint8Array;
    let fog: Uint8Array;

    if (snapshot.chunkMeta && snapshot.terrainChunks && snapshot.fogChunks) {
      // Chunked format: decode via SparseChunkMap
      const dims = snapshot.chunkMeta;
      const { w, h, d } = snapshot.meta;

      const terrainMap = new SparseChunkMap(w, h, d, dims);
      for (const tc of snapshot.terrainChunks) {
        const wireBytes = decodeBase64ToU8(tc.b64);
        const data = decodeChunk(wireBytes, dims.cw, dims.ch, dims.cd);
        terrainMap.setChunkData(tc.cx, tc.cy, tc.cz, data);
      }
      terrain = terrainMap.toMonolithic();

      const fogMap = new SparseChunkMap(w, h, d, dims);
      for (const fc of snapshot.fogChunks) {
        const wireBytes = decodeBase64ToU8(fc.b64);
        const data = decodeChunk(wireBytes, dims.cw, dims.ch, dims.cd);
        fogMap.setChunkData(fc.cx, fc.cy, fc.cz, data);
      }
      fog = fogMap.toMonolithic();
    } else {
      // Dense base64 format (legacy / small maps)
      terrain = snapshot.terrainB64
        ? decodeBase64ToU8(snapshot.terrainB64)
        : new Uint8Array(vol);
      fog = snapshot.fogB64
        ? decodeBase64ToU8(snapshot.fogB64)
        : new Uint8Array(vol);
    }

    // Build obstacles map
    const obstacles: Record<string, Obstacle> = {};
    if (snapshot.obstacles) {
      for (const o of snapshot.obstacles) {
        obstacles[o.id] = { ...o, pos: { ...o.pos }, size: { ...o.size } };
      }
    }

    // Build effects map
    const effects: Record<string, MapEffect> = {};
    if (snapshot.effects) {
      for (const e of snapshot.effects) {
        effects[e.id] = { ...e };
      }
    }

    // Custom terrain colors from snapshot
    const customTerrainColors: Record<number, string> = snapshot.customTerrainColors ?? {};

    set((state) => ({
      meta: { ...snapshot.meta },
      byId,
      order,
      blocked,
      terrain,
      fog,
      terrainVersion: state.terrainVersion + 1,
      fogVersion: state.fogVersion + 1,
      obstacles,
      effects,
      customTerrainColors,
      // Clear all pending moves — server is authoritative on snapshot
      pendingMoves: new Map(),
      // Clamp zSlice to new depth
      zSlice: Math.min(state.zSlice, Math.max(0, snapshot.meta.d - 1)),
    }));
  },

  // -----------------------------------------------------------------------
  // applyPatch — incremental update from server PATCH
  // Idempotent: applying the same patch twice produces the same state.
  // -----------------------------------------------------------------------
  applyPatch(ops: PatchOp[]) {
    set((state) => {
      let byId = { ...state.byId };
      let order = [...state.order];
      const blocked = new Set(state.blocked);
      const pendingMoves = new Map(state.pendingMoves);
      let customTerrainColors = { ...state.customTerrainColors };

      for (const op of ops) {
        const segments = op.path.split("/").filter(Boolean);

        // --- /tokens/<id> ---
        if (segments[0] === "tokens") {
          const tokenId = segments[1];

          if (op.op === "add" && segments.length === 2) {
            // Add token
            const val = op.value as MapToken;
            if (val && typeof val === "object" && "id" in val) {
              byId[val.id] = { ...(val as MapToken), pos: { ...(val as MapToken).pos } };
              if (!order.includes(val.id)) {
                order = [...order, val.id];
              }
            }
          } else if (op.op === "remove" && segments.length === 2) {
            // Remove token
            delete byId[tokenId];
            order = order.filter((id) => id !== tokenId);
            // Clean up any pending move for this token
            for (const [opId, pm] of pendingMoves) {
              if (pm.tokenId === tokenId) pendingMoves.delete(opId);
            }
          } else if (op.op === "replace" && segments.length >= 3) {
            // Replace token property
            const existing = byId[tokenId];
            if (!existing) continue;

            if (segments[2] === "pos") {
              // Authoritative position update — clear any pending move
              const newPos = op.value as Vec3;
              byId[tokenId] = {
                ...existing,
                pos: { ...newPos },
              };
              // Clear pending move for this token since server is authoritative
              for (const [opId, pm] of pendingMoves) {
                if (pm.tokenId === tokenId) pendingMoves.delete(opId);
              }
            } else {
              // Generic property replace
              byId[tokenId] = {
                ...existing,
                [segments[2]]: op.value,
              };
            }
          }
        }

        // --- /blocked/<key> ---
        if (segments[0] === "blocked") {
          const key = segments[1];
          if (op.op === "add") {
            blocked.add(key);
          } else if (op.op === "remove") {
            blocked.delete(key);
          }
        }

        // --- /customTerrainColors/<index> ---
        if (segments[0] === "customTerrainColors") {
          const idx = segments[1];
          if (op.op === "add" || op.op === "replace") {
            customTerrainColors = { ...customTerrainColors, [idx]: op.value as string };
          } else if (op.op === "remove") {
            customTerrainColors = { ...customTerrainColors };
            delete customTerrainColors[Number(idx)];
          }
        }
      }

      return { byId, order, blocked, pendingMoves, customTerrainColors };
    });
  },

  // -----------------------------------------------------------------------
  // Terrain/Fog/Obstacle domain event handlers
  // -----------------------------------------------------------------------

  applyTerrainPatch(z: number, updates: TerrainUpdateEntry[]) {
    // Mutate the existing Uint8Array in place — no clone.
    // Increment terrainVersion to signal React components to re-render.
    const { terrain, meta } = get();
    const { w, h } = meta;
    for (const u of updates) {
      if (u.x >= 0 && u.x < w && u.y >= 0 && u.y < h) {
        terrain[idx(u.x, u.y, z, w, h)] = u.terrainType;
      }
    }
    set((state) => ({ terrainVersion: state.terrainVersion + 1 }));
  },

  applyFogPatch(z: number, updates: FogUpdateEntry[]) {
    const { fog, meta } = get();
    const { w, h } = meta;
    for (const u of updates) {
      if (u.x >= 0 && u.x < w && u.y >= 0 && u.y < h) {
        fog[idx(u.x, u.y, z, w, h)] = u.visible ? 1 : 0;
      }
    }
    set((state) => ({ fogVersion: state.fogVersion + 1 }));
  },

  applyObstacleCreated(obstacle: Obstacle) {
    set((state) => ({
      obstacles: {
        ...state.obstacles,
        [obstacle.id]: { ...obstacle, pos: { ...obstacle.pos }, size: { ...obstacle.size } },
      },
    }));
  },

  applyObstacleUpdated(obstacle: Obstacle) {
    set((state) => ({
      obstacles: {
        ...state.obstacles,
        [obstacle.id]: { ...obstacle, pos: { ...obstacle.pos }, size: { ...obstacle.size } },
      },
    }));
  },

  applyObstacleDeleted(id: string) {
    set((state) => {
      const obstacles = { ...state.obstacles };
      delete obstacles[id];
      return { obstacles };
    });
  },

  applyMapResized(meta: MapMeta) {
    set({
      meta: { ...meta },
      zSlice: Math.min(get().zSlice, Math.max(0, meta.d - 1)),
    });
    // Full snapshot will follow from server, so terrain/fog/obstacles
    // will be reset by the subsequent applySnapshot call.
  },

  addPing(at: Vec3, style: "default" | "danger" | "info", by?: string) {
    const id = ++_pingId;
    const marker: PingMarker = { id, at: { ...at }, style, by, ts: Date.now() };
    set((state) => ({ pings: [...state.pings, marker] }));
    // Auto-remove after lifetime
    setTimeout(() => {
      set((state) => ({ pings: state.pings.filter((p) => p.id !== id) }));
    }, PING_LIFETIME_MS);
  },

  // -----------------------------------------------------------------------
  // Effect event handlers
  // -----------------------------------------------------------------------

  applyEffectCreated(effect: MapEffect) {
    set((state) => ({
      effects: {
        ...state.effects,
        [effect.id]: { ...effect },
      },
    }));
  },

  applyEffectUpdated(effect: MapEffect) {
    set((state) => ({
      effects: {
        ...state.effects,
        [effect.id]: { ...effect },
      },
    }));
  },

  applyEffectDeleted(id: string) {
    set((state) => {
      const effects = { ...state.effects };
      delete effects[id];
      return { effects };
    });
  },

  // -----------------------------------------------------------------------
  // Timeline log
  // -----------------------------------------------------------------------

  appendTimeline(kind: string, summary: string) {
    const entry: TimelineEntry = {
      id: ++_timelineId,
      ts: Date.now(),
      kind,
      summary,
    };
    set((state) => ({
      timeline: [...state.timeline, entry].slice(-MAX_TIMELINE_ENTRIES),
    }));
  },

  // -----------------------------------------------------------------------
  // Selection & UI
  // -----------------------------------------------------------------------

  selectToken(id: string | null) {
    set({ selectedId: id });
  },

  selectObstacle(id: string | null) {
    set({ selectedObstacleId: id });
  },

  selectBlock(key: string | null) {
    set({ selectedBlockKey: key });
  },

  addRecentTerrainColor(hex: string) {
    set((state) => {
      const filtered = state.recentTerrainColors.filter((c) => c.toLowerCase() !== hex.toLowerCase());
      return { recentTerrainColors: [hex, ...filtered].slice(0, 30) };
    });
  },

  setCustomTerrainColors(colors: Record<number, string>) {
    set({ customTerrainColors: colors });
  },

  setHoverCell(cell: Vec3 | null) {
    set({ hoverCell: cell });
  },

  setZ(z: number) {
    const { meta } = get();
    set({ zSlice: Math.max(0, Math.min(meta.d - 1, z)) });
  },

  setCellSize(px: number) {
    set({ cellSizePx: Math.max(10, Math.min(200, px)) });
  },

  toggleGrid() {
    set((s) => ({ gridOn: !s.gridOn }));
  },

  setActiveTool(tool: ActiveTool) {
    set({ activeTool: tool, selectedId: null });
  },

  setSelectedTerrainType(t: number) {
    set({ selectedTerrainType: t });
  },

  setBrushSize(size: number) {
    set({ brushSize: Math.max(1, Math.min(10, size)) });
  },

  setFogReveal(reveal: boolean) {
    set({ fogReveal: reveal });
  },

  setJumpHeight(h: number) {
    set({ jumpHeight: Math.max(0, h) });
  },

  toggleAllLayers() {
    set((s) => ({ showAllLayers: !s.showAllLayers }));
  },

  setCameraMode(mode: "orbit" | "first_person" | "free") {
    set({ cameraMode: mode });
  },

  setCameraYaw(yaw: number) {
    set({ cameraYaw: yaw });
  },

  setViewMode(mode: "dm" | "player") {
    set({ viewMode: mode });
  },

  setTerrainOpacity(terrainType: number, opacity: number) {
    set((s) => {
      // DM cap: 0.8 max; Player cap: 1.0 max
      const cap = s.viewMode === "dm" ? 0.8 : 1.0;
      const clamped = Math.max(0, Math.min(cap, opacity));
      return { terrainOpacity: { ...s.terrainOpacity, [terrainType]: clamped } };
    });
  },

  setSelectedPreset(id: string | null) {
    set({ selectedPresetId: id });
  },

  setStampRotation(rotation: number) {
    set({ stampRotation: ((rotation % 4) + 4) % 4 });
  },

  setCameraSettings(patch: Partial<CameraSettings>) {
    set((s) => {
      const merged = { ...s.cameraSettings, ...patch };
      // Clamp values to valid ranges
      merged.sensitivity = Math.max(0.1, Math.min(3.0, merged.sensitivity));
      merged.flythroughSpeed = Math.max(1, Math.min(30, merged.flythroughSpeed));
      merged.flythroughBoost = Math.max(1, Math.min(10, merged.flythroughBoost));
      merged.orbitZoomSpeed = Math.max(0.5, Math.min(5.0, merged.orbitZoomSpeed));
      merged.orbitPanSpeed = Math.max(0.5, Math.min(5.0, merged.orbitPanSpeed));
      saveCameraSettings(merged);
      return { cameraSettings: merged };
    });
  },

  setSpawnName(name: string) {
    set({ spawnName: name });
  },

  setSpawnColor(color: string) {
    set({ spawnColor: color });
  },

  setSpawnShape(shape: TokenShape) {
    set({ spawnShape: shape });
  },

  addFxCollision(note: FxCollisionNote) {
    set((state) => ({
      fxCollisions: [...state.fxCollisions, note].slice(-10),
    }));
    // Auto-dismiss after 4 seconds
    setTimeout(() => {
      set((state) => ({
        fxCollisions: state.fxCollisions.filter((n) => n.id !== note.id),
      }));
    }, 4000);
  },

  dismissFxCollision(id: number) {
    set((state) => ({
      fxCollisions: state.fxCollisions.filter((n) => n.id !== id),
    }));
  },

  setConnectionStatus(status: ConnectionStatus, error?: string) {
    set({ connectionStatus: status, lastError: error ?? null });
  },

  // -----------------------------------------------------------------------
  // Optimistic movement
  // -----------------------------------------------------------------------

  optimisticMove(tokenId: string, to: Vec3, opId: string) {
    set((state) => {
      const token = state.byId[tokenId];
      if (!token) return state;

      const pendingMoves = new Map(state.pendingMoves);
      pendingMoves.set(opId, {
        opId,
        tokenId,
        from: { ...token.pos },
      });

      return {
        byId: {
          ...state.byId,
          [tokenId]: { ...token, pos: { ...to } },
        },
        pendingMoves,
      };
    });
  },

  finalizeMove(opId: string) {
    set((state) => {
      const pendingMoves = new Map(state.pendingMoves);
      pendingMoves.delete(opId);
      return { pendingMoves };
    });
  },

  revertMove(opId: string) {
    set((state) => {
      const pending = state.pendingMoves.get(opId);
      if (!pending) return state; // Already cleared or stale — no-op

      const token = state.byId[pending.tokenId];
      if (!token) {
        // Token was removed; just clean up
        const pendingMoves = new Map(state.pendingMoves);
        pendingMoves.delete(opId);
        return { pendingMoves };
      }

      const pendingMoves = new Map(state.pendingMoves);
      pendingMoves.delete(opId);

      return {
        byId: {
          ...state.byId,
          [pending.tokenId]: { ...token, pos: { ...pending.from } },
        },
        pendingMoves,
      };
    });
  },

  // -----------------------------------------------------------------------
  // Toasts
  // -----------------------------------------------------------------------

  showToast(type: ToastType, message: string) {
    const id = ++_toastId;
    set((s) => ({
      toasts: [...s.toasts, { id, type, message, ts: Date.now() }],
    }));
  },

  dismissToast(id: number) {
    set((s) => ({
      toasts: s.toasts.filter((t) => t.id !== id),
    }));
  },

  // -----------------------------------------------------------------------
  // Condition notices
  // -----------------------------------------------------------------------

  addNotice(notice: Omit<ConditionNotice, "id" | "ts">) {
    const entry: ConditionNotice = {
      ...notice,
      id: ++_noticeId,
      ts: Date.now(),
    };
    set((s) => ({
      notices: [...s.notices, entry].slice(-MAX_NOTICES),
    }));
    // Auto-dismiss after 6 seconds
    const entryId = entry.id;
    setTimeout(() => {
      set((s) => ({
        notices: s.notices.filter((n) => n.id !== entryId),
      }));
    }, 6000);
  },

  dismissNotice(id: number) {
    set((s) => ({
      notices: s.notices.filter((n) => n.id !== id),
    }));
  },
}));
