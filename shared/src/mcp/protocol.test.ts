import { describe, it, expect } from "vitest";
import {
  PROTOCOL_VERSION,
  RejectReason,
  ErrorCode,
  RejectReasonSchema,
  ErrorCodeSchema,
  ClientIntentEnvelopeSchema,
  ServerEventEnvelopeSchema,
  decodeClientEnvelope,
  decodeServerEnvelope,
  encode,
  isClientEnvelope,
  isServerEnvelope,
  isHello,
  isIntent,
  isPing,
  isResyncRequest,
  isWelcome,
  isStateSnapshot,
  isPatch,
  isAck,
  isError,
  isPong,
  isTerrainPatch,
  isFogPatch,
  isObstacleCreated,
  isObstacleUpdated,
  isObstacleDeleted,
  isMapResized,
  isTokenMoved,
  isPinged,
  PaintTerrainPayload,
  FogPaintPayload,
  CreateObstaclePayload,
  UpdateObstaclePayload,
  DeleteObstaclePayload,
  ResizeMapPayload,
  MoveTokenDirPayload,
  PingCellPayload,
  Vec3Schema,
  Size3Schema,
  CellCoordSchema,
  TerrainUpdateEntry,
  FogUpdateEntry,
  ObstacleSchema,
  type ClientIntentEnvelope,
  type ServerEventEnvelope,
} from "./protocol.js";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const VALID_HELLO: ClientIntentEnvelope = {
  type: "HELLO",
  clientId: "c-abc123",
  protocolVersion: PROTOCOL_VERSION,
};

const VALID_INTENT: ClientIntentEnvelope = {
  type: "INTENT",
  opId: "op-001",
  intentType: "move_token",
  payload: { tokenId: "t1", x: 140, y: 280 },
};

const VALID_PING: ClientIntentEnvelope = {
  type: "PING",
  ts: 1707600000000,
};

const VALID_RESYNC: ClientIntentEnvelope = {
  type: "RESYNC_REQUEST",
  lastSeqSeen: 42,
};

const VALID_WELCOME: ServerEventEnvelope = {
  type: "WELCOME",
  seq: 0,
  sessionId: "sess-xyz",
  protocolVersion: PROTOCOL_VERSION,
  serverTime: 1707600000000,
};

const VALID_SNAPSHOT: ServerEventEnvelope = {
  type: "STATE_SNAPSHOT",
  seq: 1,
  state: {
    id: "s1",
    name: "Test",
    grid: { cellPx: 70, cols: 20, rows: 15, color: "#2a2a2a" },
    tokens: [],
    walls: [],
    fog: { mode: "hidden", revealedRects: [] },
    bgColor: "#1a1a2e",
    version: 0,
  },
};

const VALID_PATCH: ServerEventEnvelope = {
  type: "PATCH",
  seq: 2,
  patch: [{ op: "replace", path: "/tokens/0/x", value: 210 }],
};

const VALID_ACK_ACCEPTED: ServerEventEnvelope = {
  type: "ACK",
  opId: "op-001",
  accepted: true,
};

const VALID_ACK_REJECTED: ServerEventEnvelope = {
  type: "ACK",
  opId: "op-002",
  accepted: false,
  reason: RejectReason.MOVE_BLOCKED,
};

const VALID_ERROR: ServerEventEnvelope = {
  type: "ERROR",
  code: ErrorCode.PARSE_ERROR,
  message: "Malformed JSON",
};

const VALID_ERROR_WITH_OP: ServerEventEnvelope = {
  type: "ERROR",
  opId: "op-003",
  code: ErrorCode.INTERNAL,
  message: "Unexpected failure",
};

const VALID_PONG: ServerEventEnvelope = {
  type: "PONG",
  ts: 1707600000000,
};

// ---------------------------------------------------------------------------
// Client envelope parsing
// ---------------------------------------------------------------------------

describe("ClientIntentEnvelopeSchema", () => {
  it("parses HELLO", () => {
    const r = ClientIntentEnvelopeSchema.parse(VALID_HELLO);
    expect(r.type).toBe("HELLO");
    expect(r).toHaveProperty("clientId", "c-abc123");
    expect(r).toHaveProperty("protocolVersion", PROTOCOL_VERSION);
  });

  it("parses INTENT", () => {
    const r = ClientIntentEnvelopeSchema.parse(VALID_INTENT);
    expect(r.type).toBe("INTENT");
    expect(r).toHaveProperty("opId", "op-001");
    expect(r).toHaveProperty("intentType", "move_token");
  });

  it("parses PING", () => {
    const r = ClientIntentEnvelopeSchema.parse(VALID_PING);
    expect(r.type).toBe("PING");
    expect(r).toHaveProperty("ts", 1707600000000);
  });

  it("parses RESYNC_REQUEST", () => {
    const r = ClientIntentEnvelopeSchema.parse(VALID_RESYNC);
    expect(r.type).toBe("RESYNC_REQUEST");
    expect(r).toHaveProperty("lastSeqSeen", 42);
  });

  it("rejects unknown type", () => {
    expect(() =>
      ClientIntentEnvelopeSchema.parse({ type: "EXPLODE" })
    ).toThrow();
  });

  it("rejects HELLO with empty clientId", () => {
    expect(() =>
      ClientIntentEnvelopeSchema.parse({
        type: "HELLO",
        clientId: "",
        protocolVersion: PROTOCOL_VERSION,
      })
    ).toThrow();
  });

  it("rejects INTENT with missing opId", () => {
    expect(() =>
      ClientIntentEnvelopeSchema.parse({
        type: "INTENT",
        intentType: "move_token",
        payload: {},
      })
    ).toThrow();
  });

  it("rejects INTENT with empty opId", () => {
    expect(() =>
      ClientIntentEnvelopeSchema.parse({
        type: "INTENT",
        opId: "",
        intentType: "move_token",
        payload: {},
      })
    ).toThrow();
  });

  it("rejects RESYNC_REQUEST with negative seq", () => {
    expect(() =>
      ClientIntentEnvelopeSchema.parse({
        type: "RESYNC_REQUEST",
        lastSeqSeen: -1,
      })
    ).toThrow();
  });

  it("rejects RESYNC_REQUEST with fractional seq", () => {
    expect(() =>
      ClientIntentEnvelopeSchema.parse({
        type: "RESYNC_REQUEST",
        lastSeqSeen: 3.5,
      })
    ).toThrow();
  });

  it("rejects PING with missing ts", () => {
    expect(() =>
      ClientIntentEnvelopeSchema.parse({ type: "PING" })
    ).toThrow();
  });
});

// ---------------------------------------------------------------------------
// Server envelope parsing
// ---------------------------------------------------------------------------

describe("ServerEventEnvelopeSchema", () => {
  it("parses WELCOME", () => {
    const r = ServerEventEnvelopeSchema.parse(VALID_WELCOME);
    expect(r.type).toBe("WELCOME");
    expect(r).toHaveProperty("seq", 0);
    expect(r).toHaveProperty("sessionId", "sess-xyz");
  });

  it("parses STATE_SNAPSHOT", () => {
    const r = ServerEventEnvelopeSchema.parse(VALID_SNAPSHOT);
    expect(r.type).toBe("STATE_SNAPSHOT");
    expect(r).toHaveProperty("seq", 1);
  });

  it("parses PATCH", () => {
    const r = ServerEventEnvelopeSchema.parse(VALID_PATCH);
    expect(r.type).toBe("PATCH");
    expect(r).toHaveProperty("seq", 2);
  });

  it("parses ACK accepted", () => {
    const r = ServerEventEnvelopeSchema.parse(VALID_ACK_ACCEPTED);
    expect(r.type).toBe("ACK");
    expect(r).toHaveProperty("accepted", true);
    expect(r).not.toHaveProperty("reason");
  });

  it("parses ACK rejected with reason", () => {
    const r = ServerEventEnvelopeSchema.parse(VALID_ACK_REJECTED);
    expect(r.type).toBe("ACK");
    expect(r).toHaveProperty("accepted", false);
    expect(r).toHaveProperty("reason", "MOVE_BLOCKED");
  });

  it("parses ERROR without opId", () => {
    const r = ServerEventEnvelopeSchema.parse(VALID_ERROR);
    expect(r.type).toBe("ERROR");
    expect(r).toHaveProperty("code", "PARSE_ERROR");
  });

  it("parses ERROR with opId", () => {
    const r = ServerEventEnvelopeSchema.parse(VALID_ERROR_WITH_OP);
    expect(r.type).toBe("ERROR");
    expect(r).toHaveProperty("opId", "op-003");
  });

  it("parses PONG", () => {
    const r = ServerEventEnvelopeSchema.parse(VALID_PONG);
    expect(r.type).toBe("PONG");
    expect(r).toHaveProperty("ts");
  });

  it("rejects WELCOME with non-zero seq", () => {
    expect(() =>
      ServerEventEnvelopeSchema.parse({
        ...VALID_WELCOME,
        seq: 1,
      })
    ).toThrow();
  });

  it("rejects STATE_SNAPSHOT with seq 0", () => {
    expect(() =>
      ServerEventEnvelopeSchema.parse({
        ...VALID_SNAPSHOT,
        seq: 0,
      })
    ).toThrow();
  });

  it("rejects PATCH with seq 0", () => {
    expect(() =>
      ServerEventEnvelopeSchema.parse({
        ...VALID_PATCH,
        seq: 0,
      })
    ).toThrow();
  });

  it("rejects PATCH with empty ops array", () => {
    expect(() =>
      ServerEventEnvelopeSchema.parse({
        type: "PATCH",
        seq: 3,
        patch: [],
      })
    ).toThrow();
  });

  it("rejects ACK with empty opId", () => {
    expect(() =>
      ServerEventEnvelopeSchema.parse({
        type: "ACK",
        opId: "",
        accepted: true,
      })
    ).toThrow();
  });

  it("rejects ACK with invalid reason", () => {
    expect(() =>
      ServerEventEnvelopeSchema.parse({
        type: "ACK",
        opId: "op-x",
        accepted: false,
        reason: "MADE_UP_REASON",
      })
    ).toThrow();
  });

  it("rejects ERROR with invalid code", () => {
    expect(() =>
      ServerEventEnvelopeSchema.parse({
        type: "ERROR",
        code: "BOGUS_CODE",
        message: "nope",
      })
    ).toThrow();
  });

  it("rejects unknown type", () => {
    expect(() =>
      ServerEventEnvelopeSchema.parse({ type: "BOOM" })
    ).toThrow();
  });
});

// ---------------------------------------------------------------------------
// Decode helpers
// ---------------------------------------------------------------------------

describe("decodeClientEnvelope", () => {
  it("decodes valid HELLO", () => {
    const r = decodeClientEnvelope(JSON.stringify(VALID_HELLO));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.type).toBe("HELLO");
  });

  it("decodes valid INTENT", () => {
    const r = decodeClientEnvelope(JSON.stringify(VALID_INTENT));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.type).toBe("INTENT");
  });

  it("returns error for invalid JSON", () => {
    const r = decodeClientEnvelope("not json{{{");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toBe("Invalid JSON");
      expect(r.raw).toBe("not json{{{");
    }
  });

  it("returns error for valid JSON but invalid schema", () => {
    const r = decodeClientEnvelope(JSON.stringify({ type: "INTENT" }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("opId");
    }
  });
});

describe("decodeServerEnvelope", () => {
  it("decodes valid WELCOME", () => {
    const r = decodeServerEnvelope(JSON.stringify(VALID_WELCOME));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.type).toBe("WELCOME");
  });

  it("decodes valid PATCH", () => {
    const r = decodeServerEnvelope(JSON.stringify(VALID_PATCH));
    expect(r.ok).toBe(true);
  });

  it("returns error for garbage", () => {
    const r = decodeServerEnvelope("}{broken");
    expect(r.ok).toBe(false);
  });

  it("returns error for schema violation", () => {
    const r = decodeServerEnvelope(
      JSON.stringify({ type: "ACK", accepted: "yes" })
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.length).toBeGreaterThan(0);
    }
  });
});

// ---------------------------------------------------------------------------
// Encode
// ---------------------------------------------------------------------------

describe("encode", () => {
  it("round-trips a client envelope", () => {
    const json = encode(VALID_INTENT);
    const r = decodeClientEnvelope(json);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data).toEqual(VALID_INTENT);
  });

  it("round-trips a server envelope", () => {
    const json = encode(VALID_ACK_REJECTED);
    const r = decodeServerEnvelope(json);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data).toHaveProperty("reason", "MOVE_BLOCKED");
    }
  });
});

// ---------------------------------------------------------------------------
// Type guards
// ---------------------------------------------------------------------------

describe("type guards", () => {
  it("isClientEnvelope accepts valid", () => {
    expect(isClientEnvelope(VALID_HELLO)).toBe(true);
    expect(isClientEnvelope(VALID_INTENT)).toBe(true);
    expect(isClientEnvelope(VALID_PING)).toBe(true);
    expect(isClientEnvelope(VALID_RESYNC)).toBe(true);
  });

  it("isClientEnvelope rejects invalid", () => {
    expect(isClientEnvelope({ type: "NOPE" })).toBe(false);
    expect(isClientEnvelope(null)).toBe(false);
    expect(isClientEnvelope(42)).toBe(false);
  });

  it("isServerEnvelope accepts valid", () => {
    expect(isServerEnvelope(VALID_WELCOME)).toBe(true);
    expect(isServerEnvelope(VALID_ACK_ACCEPTED)).toBe(true);
    expect(isServerEnvelope(VALID_PONG)).toBe(true);
  });

  it("isServerEnvelope rejects invalid", () => {
    expect(isServerEnvelope({ type: "FAKE" })).toBe(false);
    expect(isServerEnvelope(undefined)).toBe(false);
  });

  it("message-specific guards narrow correctly", () => {
    expect(isHello(VALID_HELLO)).toBe(true);
    expect(isIntent(VALID_INTENT)).toBe(true);
    expect(isPing(VALID_PING)).toBe(true);
    expect(isResyncRequest(VALID_RESYNC)).toBe(true);

    expect(isHello(VALID_INTENT)).toBe(false);
    expect(isIntent(VALID_HELLO)).toBe(false);
  });

  it("server message-specific guards narrow correctly", () => {
    expect(isWelcome(VALID_WELCOME)).toBe(true);
    expect(isStateSnapshot(VALID_SNAPSHOT)).toBe(true);
    expect(isPatch(VALID_PATCH)).toBe(true);
    expect(isAck(VALID_ACK_ACCEPTED)).toBe(true);
    expect(isAck(VALID_ACK_REJECTED)).toBe(true);
    expect(isError(VALID_ERROR)).toBe(true);
    expect(isPong(VALID_PONG)).toBe(true);

    expect(isWelcome(VALID_PONG)).toBe(false);
    expect(isPatch(VALID_ACK_ACCEPTED)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Constant stability
// ---------------------------------------------------------------------------

describe("constant stability", () => {
  it("PROTOCOL_VERSION is mcp-map/2", () => {
    expect(PROTOCOL_VERSION).toBe("mcp-map/2");
  });

  it("RejectReason has all expected members", () => {
    const expected = [
      "MOVE_BLOCKED",
      "MOVE_OCCUPIED",
      "MOVE_OUT_OF_BOUNDS",
      "MOVE_NOT_ADJACENT",
      "MOVE_NO_FLY",
      "MOVE_JUMP_TOO_LOW",
      "MOVE_LANDING_BLOCKED",
      "TOKEN_NOT_FOUND",
      "WALL_NOT_FOUND",
      "OBSTACLE_NOT_FOUND",
      "OBSTACLE_OUT_OF_BOUNDS",
      "SCENE_NOT_FOUND",
      "DUPLICATE_OP",
      "INVALID_PAYLOAD",
      "UNAUTHORIZED",
      "COMMAND_PARSE_ERROR",
      "BUDGET_EXCEEDED",
      "RESIZE_TOO_LARGE",
      "EFFECT_NOT_FOUND",
      "EFFECT_LIMIT_REACHED",
    ];
    expect(Object.values(RejectReason).sort()).toEqual(expected.sort());
  });

  it("RejectReasonSchema accepts all RejectReason values", () => {
    for (const v of Object.values(RejectReason)) {
      expect(RejectReasonSchema.parse(v)).toBe(v);
    }
  });

  it("ErrorCode has all expected members", () => {
    const expected = [
      "PARSE_ERROR",
      "UNKNOWN_TYPE",
      "VERSION_MISMATCH",
      "SESSION_EXPIRED",
      "INTERNAL",
      "RATE_LIMITED",
    ];
    expect(Object.values(ErrorCode).sort()).toEqual(expected.sort());
  });

  it("ErrorCodeSchema accepts all ErrorCode values", () => {
    for (const v of Object.values(ErrorCode)) {
      expect(ErrorCodeSchema.parse(v)).toBe(v);
    }
  });

  it("RejectReasonSchema rejects unknown strings", () => {
    expect(() => RejectReasonSchema.parse("FAKE")).toThrow();
  });

  it("ErrorCodeSchema rejects unknown strings", () => {
    expect(() => ErrorCodeSchema.parse("FAKE")).toThrow();
  });
});

// ---------------------------------------------------------------------------
// Edge cases
// ---------------------------------------------------------------------------

describe("edge cases", () => {
  it("INTENT payload can be empty object", () => {
    const r = ClientIntentEnvelopeSchema.parse({
      type: "INTENT",
      opId: "op-empty",
      intentType: "noop",
      payload: {},
    });
    expect(r.type).toBe("INTENT");
  });

  it("INTENT payload can contain nested structures", () => {
    const r = ClientIntentEnvelopeSchema.parse({
      type: "INTENT",
      opId: "op-nested",
      intentType: "complex",
      payload: { a: { b: [1, 2, 3] }, c: null },
    });
    expect(r.type).toBe("INTENT");
  });

  it("PATCH with multiple ops parses", () => {
    const r = ServerEventEnvelopeSchema.parse({
      type: "PATCH",
      seq: 10,
      patch: [
        { op: "replace", path: "/tokens/0/x", value: 100 },
        { op: "add", path: "/tokens/-", value: { id: "new" } },
        { op: "remove", path: "/walls/0" },
      ],
    });
    expect(r.type).toBe("PATCH");
  });

  it("PATCH supports all RFC 6902 ops", () => {
    const ops = ["add", "remove", "replace", "test", "move", "copy"] as const;
    for (const op of ops) {
      const r = ServerEventEnvelopeSchema.parse({
        type: "PATCH",
        seq: 1,
        patch: [{ op, path: "/test", value: 1, from: "/other" }],
      });
      expect(r.type).toBe("PATCH");
    }
  });

  it("ERROR without opId is valid (unsolicited)", () => {
    const r = ServerEventEnvelopeSchema.parse({
      type: "ERROR",
      code: "SESSION_EXPIRED",
      message: "Timed out",
    });
    expect(r.type).toBe("ERROR");
    expect(r).not.toHaveProperty("opId");
  });
});

// ---------------------------------------------------------------------------
// v2 sub-schemas
// ---------------------------------------------------------------------------

describe("Vec3Schema", () => {
  it("parses valid Vec3", () => {
    expect(Vec3Schema.parse({ x: 0, y: 5, z: -1 })).toEqual({ x: 0, y: 5, z: -1 });
  });
  it("rejects non-integer", () => {
    expect(() => Vec3Schema.parse({ x: 1.5, y: 0, z: 0 })).toThrow();
  });
});

describe("Size3Schema", () => {
  it("parses valid Size3", () => {
    expect(Size3Schema.parse({ w: 2, h: 3, d: 1 })).toEqual({ w: 2, h: 3, d: 1 });
  });
  it("rejects zero dimensions", () => {
    expect(() => Size3Schema.parse({ w: 0, h: 1, d: 1 })).toThrow();
  });
});

describe("CellCoordSchema", () => {
  it("parses valid CellCoord", () => {
    expect(CellCoordSchema.parse({ x: 10, y: 20 })).toEqual({ x: 10, y: 20 });
  });
});

// ---------------------------------------------------------------------------
// v2 intent payload schemas
// ---------------------------------------------------------------------------

describe("PaintTerrainPayload", () => {
  it("parses brush mode", () => {
    const r = PaintTerrainPayload.parse({
      z: 0, mode: "brush", terrainType: 3, cells: [{ x: 1, y: 2 }, { x: 3, y: 4 }],
    });
    expect(r.mode).toBe("brush");
    expect(r.cells).toHaveLength(2);
  });
  it("parses rect mode", () => {
    const r = PaintTerrainPayload.parse({
      z: 1, mode: "rect", terrainType: 1, rect: { x0: 0, y0: 0, x1: 5, y1: 5 },
    });
    expect(r.rect!.x1).toBe(5);
  });
  it("parses fill mode with seedCell", () => {
    const r = PaintTerrainPayload.parse({
      z: 0, mode: "fill", terrainType: 2, seedCell: { x: 3, y: 3 },
    });
    expect(r.seedCell!.x).toBe(3);
  });
  it("rejects negative z", () => {
    expect(() => PaintTerrainPayload.parse({ z: -1, mode: "brush", terrainType: 0 })).toThrow();
  });
});

describe("FogPaintPayload", () => {
  it("parses reveal brush", () => {
    const r = FogPaintPayload.parse({
      z: 0, mode: "brush", visibility: "reveal", cells: [{ x: 0, y: 0 }],
    });
    expect(r.visibility).toBe("reveal");
  });
  it("parses hide rect", () => {
    const r = FogPaintPayload.parse({
      z: 2, mode: "rect", visibility: "hide", rect: { x0: 0, y0: 0, x1: 10, y1: 10 },
    });
    expect(r.mode).toBe("rect");
  });
});

describe("CreateObstaclePayload", () => {
  it("parses valid obstacle", () => {
    const r = CreateObstaclePayload.parse({
      pos: { x: 5, y: 5, z: 0 }, size: { w: 2, h: 2, d: 1 }, kind: "wall",
    });
    expect(r.kind).toBe("wall");
  });
  it("rejects empty kind", () => {
    expect(() => CreateObstaclePayload.parse({
      pos: { x: 0, y: 0, z: 0 }, size: { w: 1, h: 1, d: 1 }, kind: "",
    })).toThrow();
  });
});

describe("UpdateObstaclePayload", () => {
  it("parses partial update", () => {
    const r = UpdateObstaclePayload.parse({ id: "obs1", kind: "pillar" });
    expect(r.pos).toBeUndefined();
    expect(r.kind).toBe("pillar");
  });
});

describe("DeleteObstaclePayload", () => {
  it("parses valid delete", () => {
    const r = DeleteObstaclePayload.parse({ id: "obs1" });
    expect(r.id).toBe("obs1");
  });
});

describe("ResizeMapPayload", () => {
  it("parses with defaults", () => {
    const r = ResizeMapPayload.parse({
      w: 30, h: 20, d: 5, anchor: "origin", preserve: "expand_with_default",
    });
    expect(r.defaultTerrain).toBe(0);
  });
  it("parses explicit defaultTerrain", () => {
    const r = ResizeMapPayload.parse({
      w: 10, h: 10, d: 2, anchor: "center", preserve: "crop", defaultTerrain: 3,
    });
    expect(r.defaultTerrain).toBe(3);
  });
  it("rejects invalid anchor", () => {
    expect(() => ResizeMapPayload.parse({
      w: 10, h: 10, d: 1, anchor: "bottom", preserve: "crop",
    })).toThrow();
  });
});

describe("MoveTokenDirPayload", () => {
  it("parses move without jump", () => {
    const r = MoveTokenDirPayload.parse({
      id: "t1", dir: { dx: 1, dy: 0, dz: 0 },
    });
    expect(r.jumpHeight).toBeUndefined();
  });
  it("parses move with jumpHeight", () => {
    const r = MoveTokenDirPayload.parse({
      id: "t1", dir: { dx: 0, dy: -1, dz: 0 }, jumpHeight: 10,
    });
    expect(r.jumpHeight).toBe(10);
  });
  it("rejects dir magnitude > 1", () => {
    expect(() => MoveTokenDirPayload.parse({
      id: "t1", dir: { dx: 2, dy: 0, dz: 0 },
    })).toThrow();
  });
});

describe("PingCellPayload", () => {
  it("parses with default style", () => {
    const r = PingCellPayload.parse({ at: { x: 5, y: 5, z: 0 } });
    expect(r.style).toBe("default");
  });
  it("parses with explicit style", () => {
    const r = PingCellPayload.parse({ at: { x: 0, y: 0, z: 0 }, style: "danger" });
    expect(r.style).toBe("danger");
  });
});

// ---------------------------------------------------------------------------
// v2 server domain events
// ---------------------------------------------------------------------------

describe("v2 server domain events", () => {
  it("parses TERRAIN_PATCH", () => {
    const r = ServerEventEnvelopeSchema.parse({
      type: "TERRAIN_PATCH", seq: 5, z: 0,
      updates: [{ x: 1, y: 2, terrainType: 3 }],
    });
    expect(r.type).toBe("TERRAIN_PATCH");
  });

  it("parses FOG_PATCH", () => {
    const r = ServerEventEnvelopeSchema.parse({
      type: "FOG_PATCH", seq: 6, z: 1,
      updates: [{ x: 0, y: 0, visible: true }],
    });
    expect(r.type).toBe("FOG_PATCH");
  });

  it("parses OBSTACLE_CREATED", () => {
    const r = ServerEventEnvelopeSchema.parse({
      type: "OBSTACLE_CREATED", seq: 7,
      obstacle: { id: "o1", pos: { x: 1, y: 1, z: 0 }, size: { w: 2, h: 2, d: 1 }, kind: "wall" },
    });
    expect(r.type).toBe("OBSTACLE_CREATED");
  });

  it("parses OBSTACLE_UPDATED", () => {
    const r = ServerEventEnvelopeSchema.parse({
      type: "OBSTACLE_UPDATED", seq: 8,
      obstacle: { id: "o1", pos: { x: 2, y: 2, z: 0 }, size: { w: 1, h: 1, d: 2 }, kind: "pillar" },
    });
    expect(r.type).toBe("OBSTACLE_UPDATED");
  });

  it("parses OBSTACLE_DELETED", () => {
    const r = ServerEventEnvelopeSchema.parse({
      type: "OBSTACLE_DELETED", seq: 9, id: "o1",
    });
    expect(r.type).toBe("OBSTACLE_DELETED");
  });

  it("parses MAP_RESIZED", () => {
    const r = ServerEventEnvelopeSchema.parse({
      type: "MAP_RESIZED", seq: 10,
      meta: { w: 30, h: 20, d: 5 },
    });
    expect(r.type).toBe("MAP_RESIZED");
  });

  it("parses TOKEN_MOVED", () => {
    const r = ServerEventEnvelopeSchema.parse({
      type: "TOKEN_MOVED", seq: 11, id: "t1",
      to: { x: 5, y: 5, z: 0 }, cause: "keys", jumped: true,
    });
    expect(r.type).toBe("TOKEN_MOVED");
  });

  it("TOKEN_MOVED defaults jumped to false", () => {
    const r = ServerEventEnvelopeSchema.parse({
      type: "TOKEN_MOVED", seq: 12, id: "t1",
      to: { x: 3, y: 3, z: 0 }, cause: "drag",
    });
    expect((r as any).jumped).toBe(false);
  });

  it("parses PINGED", () => {
    const r = ServerEventEnvelopeSchema.parse({
      type: "PINGED", seq: 13,
      at: { x: 10, y: 10, z: 0 }, style: "info",
    });
    expect(r.type).toBe("PINGED");
  });

  it("PINGED with optional by field", () => {
    const r = ServerEventEnvelopeSchema.parse({
      type: "PINGED", seq: 14,
      at: { x: 0, y: 0, z: 0 }, style: "danger", by: "player1",
    });
    expect((r as any).by).toBe("player1");
  });

  it("rejects TERRAIN_PATCH with empty updates", () => {
    expect(() => ServerEventEnvelopeSchema.parse({
      type: "TERRAIN_PATCH", seq: 5, z: 0, updates: [],
    })).toThrow();
  });

  it("rejects FOG_PATCH with empty updates", () => {
    expect(() => ServerEventEnvelopeSchema.parse({
      type: "FOG_PATCH", seq: 5, z: 0, updates: [],
    })).toThrow();
  });

  it("rejects OBSTACLE_CREATED with missing kind", () => {
    expect(() => ServerEventEnvelopeSchema.parse({
      type: "OBSTACLE_CREATED", seq: 7,
      obstacle: { id: "o1", pos: { x: 0, y: 0, z: 0 }, size: { w: 1, h: 1, d: 1 } },
    })).toThrow();
  });
});

// ---------------------------------------------------------------------------
// v2 type guards
// ---------------------------------------------------------------------------

describe("v2 type guards", () => {
  const terrainPatch: ServerEventEnvelope = {
    type: "TERRAIN_PATCH", seq: 1, z: 0,
    updates: [{ x: 0, y: 0, terrainType: 1 }],
  };
  const fogPatch: ServerEventEnvelope = {
    type: "FOG_PATCH", seq: 2, z: 0,
    updates: [{ x: 0, y: 0, visible: true }],
  };
  const obsCreated: ServerEventEnvelope = {
    type: "OBSTACLE_CREATED", seq: 3,
    obstacle: { id: "o1", pos: { x: 0, y: 0, z: 0 }, size: { w: 1, h: 1, d: 1 }, kind: "wall" },
  };
  const obsUpdated: ServerEventEnvelope = {
    type: "OBSTACLE_UPDATED", seq: 4,
    obstacle: { id: "o1", pos: { x: 0, y: 0, z: 0 }, size: { w: 1, h: 1, d: 1 }, kind: "wall" },
  };
  const obsDeleted: ServerEventEnvelope = {
    type: "OBSTACLE_DELETED", seq: 5, id: "o1",
  };
  const mapResized: ServerEventEnvelope = {
    type: "MAP_RESIZED", seq: 6, meta: { w: 10, h: 10, d: 2 },
  };
  const tokenMoved: ServerEventEnvelope = {
    type: "TOKEN_MOVED", seq: 7, id: "t1",
    to: { x: 1, y: 1, z: 0 }, cause: "keys", jumped: false,
  };
  const pinged: ServerEventEnvelope = {
    type: "PINGED", seq: 8, at: { x: 0, y: 0, z: 0 }, style: "default",
  };

  it("isTerrainPatch", () => {
    expect(isTerrainPatch(terrainPatch)).toBe(true);
    expect(isTerrainPatch(fogPatch)).toBe(false);
  });
  it("isFogPatch", () => {
    expect(isFogPatch(fogPatch)).toBe(true);
    expect(isFogPatch(terrainPatch)).toBe(false);
  });
  it("isObstacleCreated", () => {
    expect(isObstacleCreated(obsCreated)).toBe(true);
    expect(isObstacleCreated(obsUpdated)).toBe(false);
  });
  it("isObstacleUpdated", () => {
    expect(isObstacleUpdated(obsUpdated)).toBe(true);
  });
  it("isObstacleDeleted", () => {
    expect(isObstacleDeleted(obsDeleted)).toBe(true);
  });
  it("isMapResized", () => {
    expect(isMapResized(mapResized)).toBe(true);
  });
  it("isTokenMoved", () => {
    expect(isTokenMoved(tokenMoved)).toBe(true);
  });
  it("isPinged", () => {
    expect(isPinged(pinged)).toBe(true);
  });

  it("v2 events pass isServerEnvelope", () => {
    expect(isServerEnvelope(terrainPatch)).toBe(true);
    expect(isServerEnvelope(fogPatch)).toBe(true);
    expect(isServerEnvelope(obsCreated)).toBe(true);
    expect(isServerEnvelope(obsUpdated)).toBe(true);
    expect(isServerEnvelope(obsDeleted)).toBe(true);
    expect(isServerEnvelope(mapResized)).toBe(true);
    expect(isServerEnvelope(tokenMoved)).toBe(true);
    expect(isServerEnvelope(pinged)).toBe(true);
  });

  it("v2 events decode correctly", () => {
    const r = decodeServerEnvelope(JSON.stringify(terrainPatch));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.type).toBe("TERRAIN_PATCH");
  });

  it("v2 events round-trip through encode/decode", () => {
    const json = encode(pinged);
    const r = decodeServerEnvelope(json);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.type).toBe("PINGED");
  });

  it("ObstacleSchema validates correctly", () => {
    const r = ObstacleSchema.parse({
      id: "o1", pos: { x: 0, y: 0, z: 0 }, size: { w: 3, h: 2, d: 1 }, kind: "crate",
    });
    expect(r.size.w).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// v2 reject reasons
// ---------------------------------------------------------------------------

describe("v2 reject reasons", () => {
  it("MOVE_JUMP_TOO_LOW is a valid reject reason", () => {
    expect(RejectReasonSchema.parse("MOVE_JUMP_TOO_LOW")).toBe("MOVE_JUMP_TOO_LOW");
  });
  it("MOVE_LANDING_BLOCKED is a valid reject reason", () => {
    expect(RejectReasonSchema.parse("MOVE_LANDING_BLOCKED")).toBe("MOVE_LANDING_BLOCKED");
  });
  it("OBSTACLE_NOT_FOUND is a valid reject reason", () => {
    expect(RejectReasonSchema.parse("OBSTACLE_NOT_FOUND")).toBe("OBSTACLE_NOT_FOUND");
  });
  it("OBSTACLE_OUT_OF_BOUNDS is a valid reject reason", () => {
    expect(RejectReasonSchema.parse("OBSTACLE_OUT_OF_BOUNDS")).toBe("OBSTACLE_OUT_OF_BOUNDS");
  });
  it("BUDGET_EXCEEDED is a valid reject reason", () => {
    expect(RejectReasonSchema.parse("BUDGET_EXCEEDED")).toBe("BUDGET_EXCEEDED");
  });
  it("RESIZE_TOO_LARGE is a valid reject reason", () => {
    expect(RejectReasonSchema.parse("RESIZE_TOO_LARGE")).toBe("RESIZE_TOO_LARGE");
  });
  it("ACK with v2 reject reason parses", () => {
    const r = ServerEventEnvelopeSchema.parse({
      type: "ACK", opId: "op-jump", accepted: false, reason: "MOVE_JUMP_TOO_LOW",
    });
    expect(r.type).toBe("ACK");
  });
});
