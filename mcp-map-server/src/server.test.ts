import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import WebSocket from "ws";
import { MapServer } from "./server.js";
import {
  PROTOCOL_VERSION,
  encode,
  type ServerEventEnvelope,
  type ClientIntentEnvelope,
} from "@dnd-map/shared";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const PORT = 19191; // Unique port to avoid conflicts

let server: MapServer;

function connect(): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${PORT}`);
    ws.on("open", () => resolve(ws));
    ws.on("error", reject);
  });
}

function sendAndReceive(
  ws: WebSocket,
  msg: ClientIntentEnvelope,
  count: number = 1
): Promise<ServerEventEnvelope[]> {
  return new Promise((resolve) => {
    const received: ServerEventEnvelope[] = [];
    const handler = (data: WebSocket.RawData) => {
      received.push(JSON.parse(data.toString()));
      if (received.length >= count) {
        ws.off("message", handler);
        resolve(received);
      }
    };
    ws.on("message", handler);
    ws.send(encode(msg));
  });
}

function receiveN(ws: WebSocket, count: number): Promise<ServerEventEnvelope[]> {
  return new Promise((resolve) => {
    const received: ServerEventEnvelope[] = [];
    const handler = (data: WebSocket.RawData) => {
      received.push(JSON.parse(data.toString()));
      if (received.length >= count) {
        ws.off("message", handler);
        resolve(received);
      }
    };
    ws.on("message", handler);
  });
}

async function doHello(ws: WebSocket): Promise<ServerEventEnvelope[]> {
  // Expect WELCOME + STATE_SNAPSHOT = 2 messages
  return sendAndReceive(
    ws,
    { type: "HELLO", clientId: "test-client", protocolVersion: PROTOCOL_VERSION },
    2
  );
}

function close(ws: WebSocket): Promise<void> {
  return new Promise((resolve) => {
    ws.on("close", () => resolve());
    ws.close();
  });
}

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

beforeAll(async () => {
  server = new MapServer({
    port: PORT,
    mapWidth: 10,
    mapHeight: 10,
    mapDepth: 3,
    idempotencyWindowSize: 16,
  });
  await server.start();
});

afterAll(async () => {
  await server.stop();
});

// ---------------------------------------------------------------------------
// Handshake
// ---------------------------------------------------------------------------

describe("handshake", () => {
  it("HELLO → WELCOME + STATE_SNAPSHOT", async () => {
    const ws = await connect();
    const msgs = await doHello(ws);

    expect(msgs[0].type).toBe("WELCOME");
    if (msgs[0].type === "WELCOME") {
      expect(msgs[0].seq).toBe(0);
      expect(msgs[0].protocolVersion).toBe(PROTOCOL_VERSION);
      expect(msgs[0].sessionId).toBeTruthy();
    }

    expect(msgs[1].type).toBe("STATE_SNAPSHOT");
    if (msgs[1].type === "STATE_SNAPSHOT") {
      expect(msgs[1].seq).toBeGreaterThan(0);
    }

    await close(ws);
  });

  it("rejects wrong protocol version", async () => {
    const ws = await connect();
    const msgs = await sendAndReceive(
      ws,
      { type: "HELLO", clientId: "bad-ver", protocolVersion: "mcp-map/99" },
      1
    );
    expect(msgs[0].type).toBe("ERROR");
    if (msgs[0].type === "ERROR") {
      expect(msgs[0].code).toBe("VERSION_MISMATCH");
    }
    await close(ws);
  });

  it("rejects messages before HELLO", async () => {
    const ws = await connect();
    const msgs = await sendAndReceive(
      ws,
      { type: "PING", ts: Date.now() },
      1
    );
    expect(msgs[0].type).toBe("ERROR");
    if (msgs[0].type === "ERROR") {
      expect(msgs[0].code).toBe("UNKNOWN_TYPE");
    }
    await close(ws);
  });
});

// ---------------------------------------------------------------------------
// PING / PONG
// ---------------------------------------------------------------------------

describe("heartbeat", () => {
  it("responds to PING with PONG", async () => {
    const ws = await connect();
    await doHello(ws);

    const ts = Date.now();
    const msgs = await sendAndReceive(ws, { type: "PING", ts }, 1);
    expect(msgs[0].type).toBe("PONG");
    if (msgs[0].type === "PONG") {
      expect(msgs[0].ts).toBe(ts);
    }
    await close(ws);
  });
});

// ---------------------------------------------------------------------------
// SPAWN_TOKEN
// ---------------------------------------------------------------------------

describe("SPAWN_TOKEN", () => {
  it("spawns and receives ACK + PATCH", async () => {
    const ws = await connect();
    await doHello(ws);

    const msgs = await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId: "spawn-1",
        intentType: "SPAWN_TOKEN",
        payload: { name: "Orc", color: "#e74c3c", at: { x: 0, y: 0, z: 0 } },
      },
      2 // ACK + PATCH
    );

    const ack = msgs.find((m) => m.type === "ACK");
    expect(ack).toBeDefined();
    if (ack && ack.type === "ACK") {
      expect(ack.opId).toBe("spawn-1");
      expect(ack.accepted).toBe(true);
    }

    const patch = msgs.find((m) => m.type === "PATCH");
    expect(patch).toBeDefined();
    if (patch && patch.type === "PATCH") {
      expect(patch.seq).toBeGreaterThan(0);
      expect(patch.patch[0].op).toBe("add");
      expect(patch.patch[0].path).toMatch(/^\/tokens\//);
    }

    await close(ws);
  });

  it("rejects spawn with missing name", async () => {
    const ws = await connect();
    await doHello(ws);

    const msgs = await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId: "spawn-bad",
        intentType: "SPAWN_TOKEN",
        payload: { color: "#fff" },
      },
      1
    );
    expect(msgs[0].type).toBe("ACK");
    if (msgs[0].type === "ACK") {
      expect(msgs[0].accepted).toBe(false);
      expect(msgs[0].reason).toBe("INVALID_PAYLOAD");
    }
    await close(ws);
  });
});

// ---------------------------------------------------------------------------
// MOVE_TOKEN
// ---------------------------------------------------------------------------

describe("MOVE_TOKEN", () => {
  it("moves token and receives ACK + PATCH", async () => {
    const ws = await connect();
    await doHello(ws);

    // Spawn at (1,1,0)
    const spawnMsgs = await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId: "move-spawn",
        intentType: "SPAWN_TOKEN",
        payload: { name: "Mover", color: "#3498db", at: { x: 1, y: 1, z: 0 } },
      },
      2
    );
    const spawnPatch = spawnMsgs.find((m) => m.type === "PATCH");
    // Extract token id from patch
    const tokenPath = spawnPatch && spawnPatch.type === "PATCH" ? spawnPatch.patch[0].path : "";
    const tokenId = tokenPath.replace("/tokens/", "");

    // Move to (2,1,0)
    const moveMsgs = await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId: "move-1",
        intentType: "MOVE_TOKEN",
        payload: { id: tokenId, to: { x: 2, y: 1, z: 0 } },
      },
      2
    );

    const ack = moveMsgs.find((m) => m.type === "ACK");
    expect(ack).toBeDefined();
    if (ack && ack.type === "ACK") {
      expect(ack.accepted).toBe(true);
    }

    const patch = moveMsgs.find((m) => m.type === "PATCH");
    expect(patch).toBeDefined();
    if (patch && patch.type === "PATCH") {
      expect(patch.patch[0].op).toBe("replace");
    }

    await close(ws);
  });

  it("rejects move into blocked cell", async () => {
    const ws = await connect();
    await doHello(ws);

    // Spawn at (3,3,0)
    const spawnMsgs = await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId: "block-spawn",
        intentType: "SPAWN_TOKEN",
        payload: { name: "Blocker", color: "#fff", at: { x: 3, y: 3, z: 0 } },
      },
      2
    );
    const spawnPatch = spawnMsgs.find((m) => m.type === "PATCH");
    const tokenId = spawnPatch && spawnPatch.type === "PATCH"
      ? spawnPatch.patch[0].path.replace("/tokens/", "")
      : "";

    // Block (4,3,0)
    await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId: "block-create",
        intentType: "CREATE_BLOCK",
        payload: { x: 4, y: 3, z: 0 },
      },
      2
    );

    // Try to move into blocked cell — ACK rejected + authoritative snap-back PATCH
    const moveMsgs = await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId: "block-move",
        intentType: "MOVE_TOKEN",
        payload: { id: tokenId, to: { x: 4, y: 3, z: 0 } },
      },
      2 // ACK + snap-back PATCH
    );

    const ack = moveMsgs.find((m) => m.type === "ACK");
    expect(ack).toBeDefined();
    if (ack && ack.type === "ACK") {
      expect(ack.accepted).toBe(false);
      expect(ack.reason).toBe("MOVE_BLOCKED");
    }

    await close(ws);
  });

  it("rejects dz without fly", async () => {
    const ws = await connect();
    await doHello(ws);

    // Use coordinates unlikely to collide with other tests
    const spawnMsgs = await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId: "nofly-spawn",
        intentType: "SPAWN_TOKEN",
        payload: { name: "Ground", color: "#aaa", fly: false, at: { x: 5, y: 0, z: 0 } },
      },
      2
    );

    const ack0 = spawnMsgs.find((m) => m.type === "ACK");
    expect(ack0).toBeDefined();
    if (ack0 && ack0.type === "ACK") {
      expect(ack0.accepted).toBe(true);
    }

    const tokenId = (() => {
      const p = spawnMsgs.find((m) => m.type === "PATCH");
      return p && p.type === "PATCH" ? p.patch[0].path.replace("/tokens/", "") : "";
    })();
    expect(tokenId).toBeTruthy();

    // Try to move +z without fly — expect ACK rejected + snap-back PATCH
    const moveMsgs = await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId: "nofly-move",
        intentType: "MOVE_TOKEN",
        payload: { id: tokenId, to: { x: 5, y: 0, z: 1 } },
      },
      2 // ACK + snap-back PATCH
    );

    const ack = moveMsgs.find((m) => m.type === "ACK");
    expect(ack).toBeDefined();
    if (ack && ack.type === "ACK") {
      expect(ack.accepted).toBe(false);
      expect(ack.reason).toBe("MOVE_NO_FLY");
    }

    await close(ws);
  });
});

// ---------------------------------------------------------------------------
// Idempotency
// ---------------------------------------------------------------------------

describe("idempotency", () => {
  it("duplicate opId returns cached ACK without re-executing", async () => {
    const ws = await connect();
    await doHello(ws);

    // First send
    const msgs1 = await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId: "idemp-1",
        intentType: "SPAWN_TOKEN",
        payload: { name: "Once", color: "#111", at: { x: 7, y: 7, z: 0 } },
      },
      2
    );
    const ack1 = msgs1.find((m) => m.type === "ACK");
    expect(ack1).toBeDefined();

    // Duplicate send — should get cached ACK, no new PATCH
    const msgs2 = await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId: "idemp-1",
        intentType: "SPAWN_TOKEN",
        payload: { name: "Once", color: "#111", at: { x: 7, y: 7, z: 0 } },
      },
      1 // Only ACK, no PATCH
    );
    expect(msgs2[0].type).toBe("ACK");
    if (msgs2[0].type === "ACK") {
      expect(msgs2[0].accepted).toBe(true);
      expect(msgs2[0].opId).toBe("idemp-1");
    }

    await close(ws);
  });
});

// ---------------------------------------------------------------------------
// RESYNC
// ---------------------------------------------------------------------------

describe("resync", () => {
  it("RESYNC_REQUEST yields STATE_SNAPSHOT", async () => {
    const ws = await connect();
    await doHello(ws);

    const msgs = await sendAndReceive(
      ws,
      { type: "RESYNC_REQUEST", lastSeqSeen: 0 },
      1
    );
    expect(msgs[0].type).toBe("STATE_SNAPSHOT");
    if (msgs[0].type === "STATE_SNAPSHOT") {
      expect(msgs[0].seq).toBeGreaterThan(0);
    }
    await close(ws);
  });
});

// ---------------------------------------------------------------------------
// Seq monotonicity
// ---------------------------------------------------------------------------

describe("seq monotonicity", () => {
  it("seq increases across patches", async () => {
    const ws = await connect();
    const hello = await doHello(ws);
    const snapshotSeq = hello[1].type === "STATE_SNAPSHOT" ? hello[1].seq : 0;

    // Spawn → PATCH
    const spawn = await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId: "seq-s1",
        intentType: "SPAWN_TOKEN",
        payload: { name: "Seq", color: "#000", at: { x: 9, y: 9, z: 0 } },
      },
      2
    );
    const p1 = spawn.find((m) => m.type === "PATCH");
    const seq1 = p1 && p1.type === "PATCH" ? p1.seq : 0;
    expect(seq1).toBeGreaterThan(snapshotSeq);

    // Block → PATCH
    const block = await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId: "seq-b1",
        intentType: "CREATE_BLOCK",
        payload: { x: 9, y: 8, z: 0 },
      },
      2
    );
    const p2 = block.find((m) => m.type === "PATCH");
    const seq2 = p2 && p2.type === "PATCH" ? p2.seq : 0;
    expect(seq2).toBeGreaterThan(seq1);

    await close(ws);
  });
});

// ---------------------------------------------------------------------------
// Unknown intent type
// ---------------------------------------------------------------------------

describe("unknown intent", () => {
  it("rejects unknown intentType with INVALID_PAYLOAD", async () => {
    const ws = await connect();
    await doHello(ws);

    const msgs = await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId: "unk-1",
        intentType: "FIREBALL",
        payload: {},
      },
      1
    );
    expect(msgs[0].type).toBe("ACK");
    if (msgs[0].type === "ACK") {
      expect(msgs[0].accepted).toBe(false);
      expect(msgs[0].reason).toBe("INVALID_PAYLOAD");
    }
    await close(ws);
  });
});

// ---------------------------------------------------------------------------
// Idempotency
// ---------------------------------------------------------------------------

describe("idempotency", () => {
  it("same opId twice does not double-apply (replays cached ACK)", async () => {
    const ws = await connect();
    await doHello(ws);

    const opId = "idemp-unique-" + Date.now();
    // Use z=2 to avoid collision with z=0 tests
    // First SPAWN_TOKEN — expect ACK + PATCH (2 messages)
    const msgs1 = await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId,
        intentType: "SPAWN_TOKEN",
        payload: { name: "IdempA", color: "#ff0000", at: { x: 0, y: 0, z: 2 } },
      },
      2
    );
    const ack1 = msgs1.find((m) => m.type === "ACK");
    expect(ack1).toBeTruthy();
    if (ack1 && ack1.type === "ACK") {
      expect(ack1.accepted).toBe(true);
    }

    // Second SPAWN_TOKEN with SAME opId — should get replayed ACK, not a new spawn
    const msgs2 = await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId,
        intentType: "SPAWN_TOKEN",
        payload: { name: "IdempB", color: "#00ff00", at: { x: 1, y: 1, z: 2 } },
      },
      1
    );
    const ack2 = msgs2[0];
    expect(ack2.type).toBe("ACK");
    if (ack2.type === "ACK") {
      expect(ack2.accepted).toBe(true);
    }

    await close(ws);
  }, 10_000);
});

// ---------------------------------------------------------------------------
// Obstacle size caps
// ---------------------------------------------------------------------------

describe("obstacle size caps", () => {
  it("rejects obstacle with size dimension > 50", async () => {
    const ws = await connect();
    await doHello(ws);

    const msgs = await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId: "obs-cap-over-" + Date.now(),
        intentType: "CREATE_OBSTACLE",
        payload: {
          pos: { x: 0, y: 0, z: 0 },
          size: { w: 51, h: 1, d: 1 },
          kind: "wall",
        },
      },
      1
    );
    expect(msgs[0].type).toBe("ACK");
    if (msgs[0].type === "ACK") {
      expect(msgs[0].accepted).toBe(false);
      expect(msgs[0].reason).toBe("INVALID_PAYLOAD");
    }
    await close(ws);
  });

  it("rejects obstacle with size dimension < 1", async () => {
    const ws = await connect();
    await doHello(ws);

    const msgs = await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId: "obs-cap-under-" + Date.now(),
        intentType: "CREATE_OBSTACLE",
        payload: {
          pos: { x: 0, y: 0, z: 0 },
          size: { w: 1, h: 0, d: 1 },
          kind: "wall",
        },
      },
      1
    );
    expect(msgs[0].type).toBe("ACK");
    if (msgs[0].type === "ACK") {
      expect(msgs[0].accepted).toBe(false);
      expect(msgs[0].reason).toBe("INVALID_PAYLOAD");
    }
    await close(ws);
  });
});

// ---------------------------------------------------------------------------
// MOVE_TOKEN_DIR with cause field
// ---------------------------------------------------------------------------

describe("MOVE_TOKEN_DIR cause propagation", () => {
  it("accepts cause field and propagates to TOKEN_MOVED", async () => {
    const ws = await connect();
    await doHello(ws);

    // Spawn token at a unique position (z=2 slice, corner) to avoid collision
    const spawnMsgs = await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId: "cause-spawn-" + Date.now(),
        intentType: "SPAWN_TOKEN",
        payload: { name: "CauseMover", color: "#ff0000", at: { x: 9, y: 0, z: 2 } },
      },
      2
    );
    const spawnAck = spawnMsgs.find((m) => m.type === "ACK");
    expect(spawnAck!.accepted).toBe(true);

    // Get token ID from patch (envelope uses 'patch' field for ops array)
    const spawnPatch = spawnMsgs.find((m) => m.type === "PATCH");
    expect(spawnPatch).toBeTruthy();
    const patchOps = (spawnPatch as any).patch as any[];
    const addOp = patchOps?.find((op: any) => op.op === "add");
    const tokenId = addOp ? addOp.path.split("/").pop() : undefined;
    expect(tokenId).toBeTruthy();

    // Move with cause="drag" (move -x so we don't go out of bounds from x=9)
    const moveMsgs = await sendAndReceive(
      ws,
      {
        type: "INTENT",
        opId: "cause-move-" + Date.now(),
        intentType: "MOVE_TOKEN_DIR",
        payload: {
          id: tokenId,
          dir: { dx: -1, dy: 0, dz: 0 },
          cause: "drag",
        },
      },
      3 // ACK + TOKEN_MOVED + PATCH
    );
    const moveAck = moveMsgs.find((m) => m.type === "ACK");
    expect(moveAck!.accepted).toBe(true);

    const tokenMoved = moveMsgs.find((m) => m.type === "TOKEN_MOVED");
    expect(tokenMoved).toBeTruthy();
    expect((tokenMoved as any).cause).toBe("drag");

    await close(ws);
  }, 10_000);
});
