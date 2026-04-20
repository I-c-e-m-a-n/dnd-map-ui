import { describe, it, expect, beforeEach, vi } from "vitest";
import { handleMessage, type ClientState } from "./handler.js";
import { SceneStore } from "./scene-store.js";
import type { ServerMessage } from "@dnd-map/shared";

function mockWs() {
  return {
    readyState: 1,
    OPEN: 1,
    send: vi.fn(),
  } as any;
}

describe("handleMessage", () => {
  let store: SceneStore;
  let clients: Map<string, ClientState>;
  let client: ClientState;

  beforeEach(() => {
    store = new SceneStore();
    clients = new Map();
    client = { ws: mockWs(), id: "c1", sceneId: null };
    clients.set("c1", client);
  });

  it("returns error for invalid JSON", () => {
    const out = handleMessage(client, "not json", store, clients);
    expect(out).toHaveLength(1);
    expect(out[0][1].type).toBe("error");
  });

  it("returns error for unknown type", () => {
    const out = handleMessage(
      client,
      JSON.stringify({ type: "explode" }),
      store,
      clients
    );
    expect(out).toHaveLength(1);
    expect(out[0][1].type).toBe("error");
  });

  it("loads a scene", () => {
    const scene = store.create("Test");
    const out = handleMessage(
      client,
      JSON.stringify({ type: "load_scene", sceneId: scene.id }),
      store,
      clients
    );
    expect(out).toHaveLength(1);
    const msg = out[0][1] as Extract<ServerMessage, { type: "scene_snapshot" }>;
    expect(msg.type).toBe("scene_snapshot");
    expect(msg.scene.id).toBe(scene.id);
    expect(client.sceneId).toBe(scene.id);
  });

  it("returns error for loading nonexistent scene", () => {
    const out = handleMessage(
      client,
      JSON.stringify({ type: "load_scene", sceneId: "nope" }),
      store,
      clients
    );
    expect(out[0][1].type).toBe("error");
  });

  it("moves a token and broadcasts delta", () => {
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
    client.sceneId = scene.id;

    const client2: ClientState = { ws: mockWs(), id: "c2", sceneId: scene.id };
    clients.set("c2", client2);

    const out = handleMessage(
      client,
      JSON.stringify({ type: "move_token", tokenId: token!.id, x: 140, y: 280 }),
      store,
      clients
    );
    // Both clients in scene should receive delta
    expect(out.length).toBe(2);
    expect(out[0][1].type).toBe("scene_delta");
  });

  it("returns error when moving token without scene", () => {
    const out = handleMessage(
      client,
      JSON.stringify({ type: "move_token", tokenId: "t1", x: 0, y: 0 }),
      store,
      clients
    );
    expect(out[0][1].type).toBe("error");
    expect((out[0][1] as any).code).toBe("NO_SCENE");
  });

  it("handles ping → pong broadcast", () => {
    const scene = store.create("Test");
    client.sceneId = scene.id;
    const out = handleMessage(
      client,
      JSON.stringify({ type: "ping", x: 100, y: 200 }),
      store,
      clients
    );
    expect(out).toHaveLength(1);
    expect(out[0][1].type).toBe("pong");
    expect((out[0][1] as any).sender).toBe("c1");
  });
});
