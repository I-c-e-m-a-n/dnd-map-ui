import type { WebSocket } from "ws";
import type { ClientMessage, ServerMessage } from "@dnd-map/shared";
import { ClientMessageSchema } from "@dnd-map/shared";
import { SceneStore } from "./scene-store.js";

export interface ClientState {
  ws: WebSocket;
  id: string;
  sceneId: string | null;
}

/**
 * Handles a parsed WebSocket message from a client.
 * Returns an array of [target, message] pairs to send.
 */
export function handleMessage(
  client: ClientState,
  raw: string,
  store: SceneStore,
  clients: Map<string, ClientState>
): Array<[WebSocket, ServerMessage]> {
  let msg: ClientMessage;
  try {
    msg = ClientMessageSchema.parse(JSON.parse(raw));
  } catch {
    const err: ServerMessage = {
      type: "error",
      code: "INVALID_MESSAGE",
      message: "Failed to parse message",
    };
    return [[client.ws, err]];
  }

  const out: Array<[WebSocket, ServerMessage]> = [];

  switch (msg.type) {
    case "load_scene": {
      const scene = store.get(msg.sceneId);
      if (!scene) {
        out.push([
          client.ws,
          { type: "error", code: "NOT_FOUND", message: `Scene ${msg.sceneId} not found` },
        ]);
      } else {
        client.sceneId = scene.id;
        out.push([client.ws, { type: "scene_snapshot", scene }]);
      }
      break;
    }

    case "move_token": {
      if (!client.sceneId) {
        out.push([
          client.ws,
          { type: "error", code: "NO_SCENE", message: "Load a scene first" },
        ]);
        break;
      }
      const ok = store.moveToken(client.sceneId, msg.tokenId, msg.x, msg.y);
      if (!ok) {
        out.push([
          client.ws,
          { type: "error", code: "NOT_FOUND", message: `Token ${msg.tokenId} not found` },
        ]);
        break;
      }
      const scene = store.get(client.sceneId)!;
      const delta: ServerMessage = {
        type: "scene_delta",
        sceneId: client.sceneId,
        version: scene.version,
        ops: [
          { op: "replace", path: `/tokens/${msg.tokenId}/x`, value: msg.x },
          { op: "replace", path: `/tokens/${msg.tokenId}/y`, value: msg.y },
        ],
      };
      broadcastToScene(client.sceneId, delta, clients, out);
      break;
    }

    case "add_token": {
      if (!client.sceneId) {
        out.push([
          client.ws,
          { type: "error", code: "NO_SCENE", message: "Load a scene first" },
        ]);
        break;
      }
      const token = store.addToken(client.sceneId, msg.token as any);
      if (!token) break;
      const scene2 = store.get(client.sceneId)!;
      const delta2: ServerMessage = {
        type: "scene_delta",
        sceneId: client.sceneId,
        version: scene2.version,
        ops: [{ op: "add", path: `/tokens/${token.id}`, value: token }],
      };
      broadcastToScene(client.sceneId, delta2, clients, out);
      break;
    }

    case "remove_token": {
      if (!client.sceneId) {
        out.push([
          client.ws,
          { type: "error", code: "NO_SCENE", message: "Load a scene first" },
        ]);
        break;
      }
      const removed = store.removeToken(client.sceneId, msg.tokenId);
      if (!removed) {
        out.push([
          client.ws,
          { type: "error", code: "NOT_FOUND", message: `Token ${msg.tokenId} not found` },
        ]);
        break;
      }
      const scene3 = store.get(client.sceneId)!;
      broadcastToScene(
        client.sceneId,
        {
          type: "scene_delta",
          sceneId: client.sceneId,
          version: scene3.version,
          ops: [{ op: "remove", path: `/tokens/${msg.tokenId}` }],
        },
        clients,
        out
      );
      break;
    }

    case "add_wall": {
      if (!client.sceneId) {
        out.push([
          client.ws,
          { type: "error", code: "NO_SCENE", message: "Load a scene first" },
        ]);
        break;
      }
      const wall = store.addWall(client.sceneId, msg.wall as any);
      if (!wall) break;
      const scene4 = store.get(client.sceneId)!;
      broadcastToScene(
        client.sceneId,
        {
          type: "scene_delta",
          sceneId: client.sceneId,
          version: scene4.version,
          ops: [{ op: "add", path: `/walls/${wall.id}`, value: wall }],
        },
        clients,
        out
      );
      break;
    }

    case "remove_wall": {
      if (!client.sceneId) {
        out.push([
          client.ws,
          { type: "error", code: "NO_SCENE", message: "Load a scene first" },
        ]);
        break;
      }
      const wRemoved = store.removeWall(client.sceneId, msg.wallId);
      if (!wRemoved) {
        out.push([
          client.ws,
          { type: "error", code: "NOT_FOUND", message: `Wall ${msg.wallId} not found` },
        ]);
        break;
      }
      const scene5 = store.get(client.sceneId)!;
      broadcastToScene(
        client.sceneId,
        {
          type: "scene_delta",
          sceneId: client.sceneId,
          version: scene5.version,
          ops: [{ op: "remove", path: `/walls/${msg.wallId}` }],
        },
        clients,
        out
      );
      break;
    }

    case "reveal_fog": {
      if (!client.sceneId) break;
      store.revealFog(client.sceneId, msg.rect);
      const scene6 = store.get(client.sceneId)!;
      broadcastToScene(
        client.sceneId,
        {
          type: "scene_delta",
          sceneId: client.sceneId,
          version: scene6.version,
          ops: [{ op: "add", path: "/fog/revealedRects/-", value: msg.rect }],
        },
        clients,
        out
      );
      break;
    }

    case "hide_fog": {
      if (!client.sceneId) break;
      store.hideFog(client.sceneId, msg.rect);
      const scene7 = store.get(client.sceneId)!;
      broadcastToScene(
        client.sceneId,
        { type: "scene_snapshot", scene: scene7 },
        clients,
        out
      );
      break;
    }

    case "ping": {
      if (!client.sceneId) break;
      const pong: ServerMessage = {
        type: "pong",
        x: msg.x,
        y: msg.y,
        sender: client.id,
      };
      broadcastToScene(client.sceneId, pong, clients, out);
      break;
    }
  }

  return out;
}

function broadcastToScene(
  sceneId: string,
  msg: ServerMessage,
  clients: Map<string, ClientState>,
  out: Array<[WebSocket, ServerMessage]>
) {
  for (const c of clients.values()) {
    if (c.sceneId === sceneId) {
      out.push([c.ws, msg]);
    }
  }
}
