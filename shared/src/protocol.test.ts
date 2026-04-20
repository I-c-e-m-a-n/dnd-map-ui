import { describe, it, expect } from "vitest";
import { ClientMessageSchema, ServerMessageSchema } from "./protocol.js";

describe("ClientMessageSchema", () => {
  it("parses load_scene", () => {
    const m = ClientMessageSchema.parse({ type: "load_scene", sceneId: "s1" });
    expect(m.type).toBe("load_scene");
  });

  it("parses move_token", () => {
    const m = ClientMessageSchema.parse({
      type: "move_token",
      tokenId: "t1",
      x: 140,
      y: 280,
    });
    expect(m.type).toBe("move_token");
  });

  it("parses add_token", () => {
    const m = ClientMessageSchema.parse({
      type: "add_token",
      token: { label: "Orc", x: 70, y: 70 },
    });
    expect(m.type).toBe("add_token");
  });

  it("parses remove_token", () => {
    const m = ClientMessageSchema.parse({
      type: "remove_token",
      tokenId: "t1",
    });
    expect(m.type).toBe("remove_token");
  });

  it("parses add_wall", () => {
    const m = ClientMessageSchema.parse({
      type: "add_wall",
      wall: { x1: 0, y1: 0, x2: 70, y2: 0 },
    });
    expect(m.type).toBe("add_wall");
  });

  it("parses ping", () => {
    const m = ClientMessageSchema.parse({ type: "ping", x: 100, y: 200 });
    expect(m.type).toBe("ping");
  });

  it("rejects unknown type", () => {
    expect(() =>
      ClientMessageSchema.parse({ type: "explode", target: "everything" })
    ).toThrow();
  });
});

describe("ServerMessageSchema", () => {
  it("parses scene_snapshot", () => {
    const m = ServerMessageSchema.parse({
      type: "scene_snapshot",
      scene: { id: "s1", name: "Test", grid: {} },
    });
    expect(m.type).toBe("scene_snapshot");
  });

  it("parses error", () => {
    const m = ServerMessageSchema.parse({
      type: "error",
      code: "NOT_FOUND",
      message: "Scene not found",
    });
    expect(m.type).toBe("error");
  });

  it("parses pong", () => {
    const m = ServerMessageSchema.parse({
      type: "pong",
      x: 100,
      y: 200,
      sender: "user1",
    });
    expect(m.type).toBe("pong");
  });

  it("parses scene_delta", () => {
    const m = ServerMessageSchema.parse({
      type: "scene_delta",
      sceneId: "s1",
      version: 2,
      ops: [{ op: "replace", path: "/tokens/0/x", value: 210 }],
    });
    expect(m.type).toBe("scene_delta");
  });
});
