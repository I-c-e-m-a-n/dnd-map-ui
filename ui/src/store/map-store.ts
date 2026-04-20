import { create } from "zustand";
import type { Scene, Token, ClientMessage, ServerMessage } from "@dnd-map/shared";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ConnectionState = "disconnected" | "connecting" | "connected" | "error";

export type ActiveTool = "select" | "token_add" | "ping";

export interface Ping {
  x: number;
  y: number;
  sender: string;
  ts: number;
}

interface SceneListItem {
  id: string;
  name: string;
}

export interface MapState {
  // Connection
  connectionState: ConnectionState;
  ws: WebSocket | null;
  connect: (url: string) => void;
  disconnect: () => void;

  // Scene
  scene: Scene | null;
  sceneList: SceneListItem[];
  loadScene: (sceneId: string) => void;

  // Camera
  camera: { x: number; y: number; zoom: number };
  panCamera: (dx: number, dy: number) => void;
  zoomCamera: (factor: number, cx: number, cy: number) => void;
  resetCamera: () => void;

  // Tool
  activeTool: ActiveTool;
  setTool: (tool: ActiveTool) => void;

  // Token interaction
  selectedTokenId: string | null;
  selectToken: (id: string | null) => void;
  moveToken: (tokenId: string, x: number, y: number) => void;
  addToken: (label: string, x: number, y: number, color: string) => void;
  removeToken: (tokenId: string) => void;

  // Ping
  pings: Ping[];
  sendPing: (x: number, y: number) => void;

  // Internal
  _send: (msg: ClientMessage) => void;
  _onMessage: (msg: ServerMessage | { type: "scene_list"; scenes: SceneListItem[] }) => void;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useMapStore = create<MapState>((set, get) => ({
  // -- Connection -----------------------------------------------------------
  connectionState: "disconnected",
  ws: null,

  connect(url: string) {
    const prev = get().ws;
    if (prev) {
      prev.close();
    }
    set({ connectionState: "connecting" });

    const ws = new WebSocket(url);

    ws.onopen = () => {
      set({ ws, connectionState: "connected" });
    };

    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        get()._onMessage(data);
      } catch {
        console.warn("[map-store] Failed to parse server message");
      }
    };

    ws.onerror = () => {
      set({ connectionState: "error" });
    };

    ws.onclose = () => {
      set({ ws: null, connectionState: "disconnected" });
    };
  },

  disconnect() {
    get().ws?.close();
    set({ ws: null, connectionState: "disconnected" });
  },

  // -- Scene ----------------------------------------------------------------
  scene: null,
  sceneList: [],

  loadScene(sceneId: string) {
    get()._send({ type: "load_scene", sceneId });
  },

  // -- Camera ---------------------------------------------------------------
  camera: { x: 0, y: 0, zoom: 1 },

  panCamera(dx: number, dy: number) {
    set((s) => ({
      camera: { ...s.camera, x: s.camera.x + dx, y: s.camera.y + dy },
    }));
  },

  zoomCamera(factor: number, cx: number, cy: number) {
    set((s) => {
      const newZoom = Math.max(0.25, Math.min(4, s.camera.zoom * factor));
      const ratio = newZoom / s.camera.zoom;
      return {
        camera: {
          x: cx - (cx - s.camera.x) * ratio,
          y: cy - (cy - s.camera.y) * ratio,
          zoom: newZoom,
        },
      };
    });
  },

  resetCamera() {
    set({ camera: { x: 0, y: 0, zoom: 1 } });
  },

  // -- Tool -----------------------------------------------------------------
  activeTool: "select",

  setTool(tool: ActiveTool) {
    set({ activeTool: tool, selectedTokenId: null });
  },

  // -- Token interaction ----------------------------------------------------
  selectedTokenId: null,

  selectToken(id: string | null) {
    set({ selectedTokenId: id });
  },

  moveToken(tokenId: string, x: number, y: number) {
    get()._send({ type: "move_token", tokenId, x, y });
  },

  addToken(label: string, x: number, y: number, color: string) {
    get()._send({
      type: "add_token",
      token: {
        label,
        x,
        y,
        width: 1,
        height: 1,
        color: color as `#${string}`,
        layer: "tokens",
        visible: true,
        conditions: [],
      },
    });
  },

  removeToken(tokenId: string) {
    get()._send({ type: "remove_token", tokenId });
  },

  // -- Ping -----------------------------------------------------------------
  pings: [],

  sendPing(x: number, y: number) {
    get()._send({ type: "ping", x, y });
  },

  // -- Internal -------------------------------------------------------------
  _send(msg: ClientMessage) {
    const ws = get().ws;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  },

  _onMessage(data) {
    switch (data.type) {
      case "scene_list":
        set({ sceneList: (data as any).scenes });
        break;

      case "scene_snapshot":
        set({ scene: data.scene });
        break;

      case "scene_delta": {
        const scene = get().scene;
        if (!scene || scene.id !== data.sceneId) break;
        // For MVP: request fresh snapshot on any delta
        // A production system would apply JSON patches here
        get()._send({ type: "load_scene", sceneId: scene.id });
        break;
      }

      case "pong": {
        const ping: Ping = {
          x: data.x,
          y: data.y,
          sender: data.sender,
          ts: Date.now(),
        };
        set((s) => ({ pings: [...s.pings.slice(-9), ping] }));
        // Auto-remove after 3s
        setTimeout(() => {
          set((s) => ({ pings: s.pings.filter((p) => p !== ping) }));
        }, 3000);
        break;
      }

      case "error":
        console.error(`[map-server] ${data.code}: ${data.message}`);
        break;
    }
  },
}));
