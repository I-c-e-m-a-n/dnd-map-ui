/**
 * MCP Map Protocol — Classical Communication Criteria
 * ====================================================
 *
 * Wire format: JSON over WebSocket, one message per frame.
 *
 * Versioning
 * ----------
 * Every session begins with HELLO / WELCOME carrying `protocolVersion`.
 * Both sides MUST reject mismatched versions.  Current: "mcp-map/2".
 * v2 adds: terrain painting, fog-of-war, obstacles, map resize,
 * directional movement with jump, and ping broadcast.
 *
 * Message IDs & Sequencing
 * ------------------------
 * - Client intents carry a unique `opId` (UUIDv4 or nanoid).
 *   Server stores recent opIds in a sliding window to guarantee idempotency;
 *   duplicate opIds receive the original ACK without re-executing.
 * - Server events that describe or mutate authoritative state carry a
 *   monotonically increasing `seq` (starts at 1 after WELCOME).
 *   WELCOME itself has seq 0.
 * - If the client detects a gap (receivedSeq > lastSeqSeen + 1), it MUST
 *   send RESYNC_REQUEST with the last contiguous seq it holds.
 *   Server responds with a full STATE_SNAPSHOT from which the client rebuilds.
 *
 * Ack / Error
 * -----------
 * Every INTENT receives exactly one ACK{opId, accepted, reason?}.
 * Unsolicited errors (not tied to an intent) use ERROR{opId:undefined}.
 *
 * Heartbeat
 * ---------
 * Client sends PING{ts} periodically; server replies PONG{ts}.
 * If no PONG arrives within 2 × heartbeat interval, client reconnects.
 * On reconnect the client sends HELLO then RESYNC_REQUEST{lastSeqSeen}.
 *
 * State Flow
 * ----------
 * 1. Client → HELLO
 * 2. Server → WELCOME (seq 0)
 * 3. Server → STATE_SNAPSHOT (seq 1, full scene + terrain/fog/obstacles)
 * 4. Client → INTENT … Server → ACK + domain PATCH (seq N)
 * 5. Ongoing: PING/PONG, PATCH stream, resync on gap
 *
 * Intent Types (v2)
 * -----------------
 * SPAWN_TOKEN, MOVE_TOKEN, MOVE_TOKEN_DIR, SET_TOKEN_FLY,
 * CREATE_BLOCK, CLEAR_BLOCK, TEXT_COMMAND,
 * PAINT_TERRAIN, FOG_PAINT,
 * CREATE_OBSTACLE, UPDATE_OBSTACLE, DELETE_OBSTACLE,
 * RESIZE_MAP, PING_CELL
 *
 * Server Patch Types (v2)
 * -----------------------
 * STATE_SNAPSHOT (full), PATCH (RFC 6902),
 * TERRAIN_PATCH, FOG_PATCH,
 * OBSTACLE_CREATED, OBSTACLE_UPDATED, OBSTACLE_DELETED,
 * MAP_RESIZED, TOKEN_MOVED, PINGED
 */

import { z } from "zod";
import { SceneSchema } from "../types.js";
import { S2C_Notice } from "./materials.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const PROTOCOL_VERSION = "mcp-map/2" as const;

/** Reason codes attached to rejected ACKs. */
export const RejectReason = {
  MOVE_BLOCKED: "MOVE_BLOCKED",
  MOVE_OCCUPIED: "MOVE_OCCUPIED",
  MOVE_OUT_OF_BOUNDS: "MOVE_OUT_OF_BOUNDS",
  MOVE_NOT_ADJACENT: "MOVE_NOT_ADJACENT",
  MOVE_NO_FLY: "MOVE_NO_FLY",
  MOVE_JUMP_TOO_LOW: "MOVE_JUMP_TOO_LOW",
  MOVE_LANDING_BLOCKED: "MOVE_LANDING_BLOCKED",
  TOKEN_NOT_FOUND: "TOKEN_NOT_FOUND",
  WALL_NOT_FOUND: "WALL_NOT_FOUND",
  OBSTACLE_NOT_FOUND: "OBSTACLE_NOT_FOUND",
  OBSTACLE_OUT_OF_BOUNDS: "OBSTACLE_OUT_OF_BOUNDS",
  SCENE_NOT_FOUND: "SCENE_NOT_FOUND",
  DUPLICATE_OP: "DUPLICATE_OP",
  INVALID_PAYLOAD: "INVALID_PAYLOAD",
  UNAUTHORIZED: "UNAUTHORIZED",
  COMMAND_PARSE_ERROR: "COMMAND_PARSE_ERROR",
  BUDGET_EXCEEDED: "BUDGET_EXCEEDED",
  RESIZE_TOO_LARGE: "RESIZE_TOO_LARGE",
  EFFECT_NOT_FOUND: "EFFECT_NOT_FOUND",
  EFFECT_LIMIT_REACHED: "EFFECT_LIMIT_REACHED",
} as const;
export type RejectReason = (typeof RejectReason)[keyof typeof RejectReason];

export const RejectReasonSchema = z.enum([
  RejectReason.MOVE_BLOCKED,
  RejectReason.MOVE_OCCUPIED,
  RejectReason.MOVE_OUT_OF_BOUNDS,
  RejectReason.MOVE_NOT_ADJACENT,
  RejectReason.MOVE_NO_FLY,
  RejectReason.MOVE_JUMP_TOO_LOW,
  RejectReason.MOVE_LANDING_BLOCKED,
  RejectReason.TOKEN_NOT_FOUND,
  RejectReason.WALL_NOT_FOUND,
  RejectReason.OBSTACLE_NOT_FOUND,
  RejectReason.OBSTACLE_OUT_OF_BOUNDS,
  RejectReason.SCENE_NOT_FOUND,
  RejectReason.DUPLICATE_OP,
  RejectReason.INVALID_PAYLOAD,
  RejectReason.UNAUTHORIZED,
  RejectReason.COMMAND_PARSE_ERROR,
  RejectReason.BUDGET_EXCEEDED,
  RejectReason.RESIZE_TOO_LARGE,
  RejectReason.EFFECT_NOT_FOUND,
  RejectReason.EFFECT_LIMIT_REACHED,
]);

/** Error codes for unsolicited ERROR events. */
export const ErrorCode = {
  PARSE_ERROR: "PARSE_ERROR",
  UNKNOWN_TYPE: "UNKNOWN_TYPE",
  VERSION_MISMATCH: "VERSION_MISMATCH",
  SESSION_EXPIRED: "SESSION_EXPIRED",
  INTERNAL: "INTERNAL",
  RATE_LIMITED: "RATE_LIMITED",
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export const ErrorCodeSchema = z.enum([
  ErrorCode.PARSE_ERROR,
  ErrorCode.UNKNOWN_TYPE,
  ErrorCode.VERSION_MISMATCH,
  ErrorCode.SESSION_EXPIRED,
  ErrorCode.INTERNAL,
  ErrorCode.RATE_LIMITED,
]);

// ---------------------------------------------------------------------------
// Common sub-schemas
// ---------------------------------------------------------------------------

export const Vec3Schema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  z: z.number().int(),
});
export type Vec3 = z.infer<typeof Vec3Schema>;

export const Size3Schema = z.object({
  w: z.number().int().min(1),
  h: z.number().int().min(1),
  d: z.number().int().min(1),
});
export type Size3 = z.infer<typeof Size3Schema>;

export const CellCoordSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
});
export type CellCoord = z.infer<typeof CellCoordSchema>;

// ---------------------------------------------------------------------------
// Intent payload schemas (v2)
// ---------------------------------------------------------------------------

export const PaintTerrainPayload = z.object({
  z: z.number().int().nonnegative(),
  mode: z.enum(["brush", "rect", "fill"]),
  terrainType: z.number().int().nonnegative(),
  cells: z.array(CellCoordSchema).optional(),
  rect: z.object({ x0: z.number().int(), y0: z.number().int(), x1: z.number().int(), y1: z.number().int() }).optional(),
  seedCell: CellCoordSchema.optional(),
});
export type PaintTerrainPayload = z.infer<typeof PaintTerrainPayload>;

export const FogPaintPayload = z.object({
  z: z.number().int().nonnegative(),
  mode: z.enum(["brush", "rect"]),
  visibility: z.enum(["reveal", "hide"]),
  cells: z.array(CellCoordSchema).optional(),
  rect: z.object({ x0: z.number().int(), y0: z.number().int(), x1: z.number().int(), y1: z.number().int() }).optional(),
});
export type FogPaintPayload = z.infer<typeof FogPaintPayload>;

export const CreateObstaclePayload = z.object({
  pos: Vec3Schema,
  size: Size3Schema,
  kind: z.string().min(1),
});
export type CreateObstaclePayload = z.infer<typeof CreateObstaclePayload>;

export const UpdateObstaclePayload = z.object({
  id: z.string().min(1),
  pos: Vec3Schema.optional(),
  size: Size3Schema.optional(),
  kind: z.string().min(1).optional(),
});
export type UpdateObstaclePayload = z.infer<typeof UpdateObstaclePayload>;

export const DeleteObstaclePayload = z.object({
  id: z.string().min(1),
});
export type DeleteObstaclePayload = z.infer<typeof DeleteObstaclePayload>;

export const ResizeMapPayload = z.object({
  w: z.number().int().min(1),
  h: z.number().int().min(1),
  d: z.number().int().min(1),
  anchor: z.enum(["origin", "center"]),
  preserve: z.enum(["crop", "expand_with_default"]),
  defaultTerrain: z.number().int().nonnegative().default(0),
});
export type ResizeMapPayload = z.infer<typeof ResizeMapPayload>;

export const MoveTokenDirPayload = z.object({
  id: z.string().min(1),
  dir: z.object({
    dx: z.number().int().min(-1).max(1),
    dy: z.number().int().min(-1).max(1),
    dz: z.number().int().min(-1).max(1),
  }),
  jumpHeight: z.number().nonnegative().optional(),
  cause: z.enum(["keys", "drag", "text"]).optional(),
});
export type MoveTokenDirPayload = z.infer<typeof MoveTokenDirPayload>;

export const PingCellPayload = z.object({
  at: Vec3Schema,
  style: z.enum(["default", "danger", "info"]).default("default"),
});
export type PingCellPayload = z.infer<typeof PingCellPayload>;

// ---------------------------------------------------------------------------
// Effect entity schema
// ---------------------------------------------------------------------------

/** Damage/visual palette for procedural FX coloring. */
export const EffectPaletteSchema = z.enum([
  "arcane", "fire", "ice", "necrotic", "holy",
  "lightning", "poison", "force", "psychic", "shadow",
  "neutral",
]);
export type EffectPalette = z.infer<typeof EffectPaletteSchema>;

/** How an effect is anchored in the world. */
export const EffectAnchorSchema = z.object({
  type: z.enum(["world", "token"]),
  pos: Vec3Schema.optional(),
  tokenId: z.string().min(1).optional(),
});
export type EffectAnchor = z.infer<typeof EffectAnchorSchema>;

/** Geometric shape of an effect. */
export const EffectShapeSchema = z.object({
  type: z.enum(["point", "line", "cone", "sphere", "box", "ring", "cylinder", "custom_poly"]),
  radiusCells: z.number().nonnegative().optional(),
  lengthCells: z.number().nonnegative().optional(),
  angleDeg: z.number().optional(),
  heightCells: z.number().nonnegative().optional(),
  widthCells: z.number().nonnegative().optional(),
  from: Vec3Schema.optional(),
  to: Vec3Schema.optional(),
  direction: z.object({ dx: z.number(), dy: z.number() }).optional(),
  points: z.array(CellCoordSchema).max(64).optional(),
});
export type EffectShape = z.infer<typeof EffectShapeSchema>;

/** Visual style parameters for procedural rendering. */
export const EffectStyleSchema = z.object({
  palette: EffectPaletteSchema,
  intensity: z.number().min(0).max(1).default(0.7),
  opacity: z.number().min(0).max(1).default(0.5),
  stroke: z.number().nonnegative().optional(),
  glow: z.number().nonnegative().optional(),
  additive: z.boolean().optional(),
  label: z.string().max(64).optional(),
});
export type EffectStyle = z.infer<typeof EffectStyleSchema>;

/** Timing/lifecycle for an effect. */
export const EffectTimingSchema = z.object({
  createdAtServerMs: z.number(),
  ttlMs: z.number().nonnegative().default(0),
  phase: z.enum(["cast", "travel", "impact", "linger"]).optional(),
});
export type EffectTiming = z.infer<typeof EffectTimingSchema>;

/** Optional flags controlling world interaction. */
export const EffectFlagsSchema = z.object({
  blocksVision: z.boolean().optional(),
  occludes: z.boolean().optional(),
}).optional();
export type EffectFlags = z.infer<typeof EffectFlagsSchema>;

/** Full Effect entity as stored on the server and synchronized to clients. */
export const EffectSchema = z.object({
  id: z.string().min(1),
  kind: z.string().min(1),
  ownerId: z.string().optional(),
  anchor: EffectAnchorSchema,
  shape: EffectShapeSchema,
  style: EffectStyleSchema,
  timing: EffectTimingSchema,
  flags: EffectFlagsSchema,
});
export type Effect = z.infer<typeof EffectSchema>;

// ---------------------------------------------------------------------------
// Effect intent payloads
// ---------------------------------------------------------------------------

export const CreateEffectPayload = z.object({
  kind: z.string().min(1),
  ownerId: z.string().optional(),
  anchor: EffectAnchorSchema,
  shape: EffectShapeSchema,
  style: EffectStyleSchema,
  ttlMs: z.number().nonnegative().default(0),
  phase: z.enum(["cast", "travel", "impact", "linger"]).optional(),
  flags: EffectFlagsSchema,
});
export type CreateEffectPayload = z.infer<typeof CreateEffectPayload>;

export const UpdateEffectPayload = z.object({
  id: z.string().min(1),
  anchor: EffectAnchorSchema.optional(),
  shape: EffectShapeSchema.optional(),
  style: EffectStyleSchema.partial().optional(),
  ttlMs: z.number().nonnegative().optional(),
  phase: z.enum(["cast", "travel", "impact", "linger"]).optional(),
  flags: EffectFlagsSchema,
});
export type UpdateEffectPayload = z.infer<typeof UpdateEffectPayload>;

export const DeleteEffectPayload = z.object({
  id: z.string().min(1),
});
export type DeleteEffectPayload = z.infer<typeof DeleteEffectPayload>;

// ---------------------------------------------------------------------------
// Server domain event schemas (v2)
// ---------------------------------------------------------------------------

export const TerrainUpdateEntry = z.object({
  x: z.number().int(),
  y: z.number().int(),
  terrainType: z.number().int().nonnegative(),
});
export type TerrainUpdateEntry = z.infer<typeof TerrainUpdateEntry>;

export const FogUpdateEntry = z.object({
  x: z.number().int(),
  y: z.number().int(),
  visible: z.boolean(),
});
export type FogUpdateEntry = z.infer<typeof FogUpdateEntry>;

export const ObstacleSchema = z.object({
  id: z.string().min(1),
  pos: Vec3Schema,
  size: Size3Schema,
  kind: z.string().min(1),
});
export type Obstacle = z.infer<typeof ObstacleSchema>;

export const S2C_TerrainPatch = z.object({
  type: z.literal("TERRAIN_PATCH"),
  seq: z.number().int().positive(),
  z: z.number().int().nonnegative(),
  updates: z.array(TerrainUpdateEntry).min(1),
});
export type S2C_TerrainPatch = z.infer<typeof S2C_TerrainPatch>;

export const S2C_FogPatch = z.object({
  type: z.literal("FOG_PATCH"),
  seq: z.number().int().positive(),
  z: z.number().int().nonnegative(),
  updates: z.array(FogUpdateEntry).min(1),
});
export type S2C_FogPatch = z.infer<typeof S2C_FogPatch>;

export const S2C_ObstacleCreated = z.object({
  type: z.literal("OBSTACLE_CREATED"),
  seq: z.number().int().positive(),
  obstacle: ObstacleSchema,
});
export type S2C_ObstacleCreated = z.infer<typeof S2C_ObstacleCreated>;

export const S2C_ObstacleUpdated = z.object({
  type: z.literal("OBSTACLE_UPDATED"),
  seq: z.number().int().positive(),
  obstacle: ObstacleSchema,
});
export type S2C_ObstacleUpdated = z.infer<typeof S2C_ObstacleUpdated>;

export const S2C_ObstacleDeleted = z.object({
  type: z.literal("OBSTACLE_DELETED"),
  seq: z.number().int().positive(),
  id: z.string().min(1),
});
export type S2C_ObstacleDeleted = z.infer<typeof S2C_ObstacleDeleted>;

export const S2C_MapResized = z.object({
  type: z.literal("MAP_RESIZED"),
  seq: z.number().int().positive(),
  meta: z.object({ w: z.number().int().positive(), h: z.number().int().positive(), d: z.number().int().positive() }),
});
export type S2C_MapResized = z.infer<typeof S2C_MapResized>;

export const S2C_TokenMoved = z.object({
  type: z.literal("TOKEN_MOVED"),
  seq: z.number().int().positive(),
  id: z.string().min(1),
  to: Vec3Schema,
  cause: z.enum(["keys", "drag", "text"]),
  jumped: z.boolean().default(false),
});
export type S2C_TokenMoved = z.infer<typeof S2C_TokenMoved>;

export const S2C_Pinged = z.object({
  type: z.literal("PINGED"),
  seq: z.number().int().positive(),
  at: Vec3Schema,
  style: z.enum(["default", "danger", "info"]),
  by: z.string().optional(),
});
export type S2C_Pinged = z.infer<typeof S2C_Pinged>;

// ---------------------------------------------------------------------------
// Effect domain events
// ---------------------------------------------------------------------------

export const S2C_EffectCreated = z.object({
  type: z.literal("EFFECT_CREATED"),
  seq: z.number().int().positive(),
  effect: EffectSchema,
});
export type S2C_EffectCreated = z.infer<typeof S2C_EffectCreated>;

export const S2C_EffectUpdated = z.object({
  type: z.literal("EFFECT_UPDATED"),
  seq: z.number().int().positive(),
  effect: EffectSchema,
});
export type S2C_EffectUpdated = z.infer<typeof S2C_EffectUpdated>;

export const S2C_EffectDeleted = z.object({
  type: z.literal("EFFECT_DELETED"),
  seq: z.number().int().positive(),
  id: z.string().min(1),
  reason: z.enum(["manual", "expired"]).default("manual"),
});
export type S2C_EffectDeleted = z.infer<typeof S2C_EffectDeleted>;

// ---------------------------------------------------------------------------
// JSON Patch operation (RFC 6902 subset)
// ---------------------------------------------------------------------------

export const PatchOpSchema = z.object({
  op: z.enum(["add", "remove", "replace", "test", "move", "copy"]),
  path: z.string(),
  from: z.string().optional(),
  value: z.unknown().optional(),
});
export type PatchOp = z.infer<typeof PatchOpSchema>;

// ---------------------------------------------------------------------------
// Client → Server message types
// ---------------------------------------------------------------------------

export const C2S_Hello = z.object({
  type: z.literal("HELLO"),
  clientId: z.string().min(1),
  protocolVersion: z.string().min(1),
});
export type C2S_Hello = z.infer<typeof C2S_Hello>;

export const C2S_Intent = z.object({
  type: z.literal("INTENT"),
  opId: z.string().min(1),
  intentType: z.string().min(1),
  payload: z.record(z.unknown()),
});
export type C2S_Intent = z.infer<typeof C2S_Intent>;

export const C2S_Ping = z.object({
  type: z.literal("PING"),
  ts: z.number(),
});
export type C2S_Ping = z.infer<typeof C2S_Ping>;

export const C2S_ResyncRequest = z.object({
  type: z.literal("RESYNC_REQUEST"),
  lastSeqSeen: z.number().int().nonnegative(),
});
export type C2S_ResyncRequest = z.infer<typeof C2S_ResyncRequest>;

// ---------------------------------------------------------------------------
// Client envelope
// ---------------------------------------------------------------------------

export const ClientIntentEnvelopeSchema = z.discriminatedUnion("type", [
  C2S_Hello,
  C2S_Intent,
  C2S_Ping,
  C2S_ResyncRequest,
]);
export type ClientIntentEnvelope = z.infer<typeof ClientIntentEnvelopeSchema>;

// ---------------------------------------------------------------------------
// Server → Client message types
// ---------------------------------------------------------------------------

export const S2C_Welcome = z.object({
  type: z.literal("WELCOME"),
  seq: z.literal(0),
  sessionId: z.string().min(1),
  protocolVersion: z.string().min(1),
  serverTime: z.number(),
});
export type S2C_Welcome = z.infer<typeof S2C_Welcome>;

export const S2C_StateSnapshot = z.object({
  type: z.literal("STATE_SNAPSHOT"),
  seq: z.number().int().positive(),
  state: SceneSchema,
});
export type S2C_StateSnapshot = z.infer<typeof S2C_StateSnapshot>;

export const S2C_Patch = z.object({
  type: z.literal("PATCH"),
  seq: z.number().int().positive(),
  patch: z.array(PatchOpSchema).min(1),
});
export type S2C_Patch = z.infer<typeof S2C_Patch>;

export const S2C_Ack = z.object({
  type: z.literal("ACK"),
  opId: z.string().min(1),
  accepted: z.boolean(),
  reason: RejectReasonSchema.optional(),
});
export type S2C_Ack = z.infer<typeof S2C_Ack>;

export const S2C_Error = z.object({
  type: z.literal("ERROR"),
  opId: z.string().optional(),
  code: ErrorCodeSchema,
  message: z.string(),
});
export type S2C_Error = z.infer<typeof S2C_Error>;

export const S2C_Pong = z.object({
  type: z.literal("PONG"),
  ts: z.number(),
});
export type S2C_Pong = z.infer<typeof S2C_Pong>;

// ---------------------------------------------------------------------------
// Server envelope
// ---------------------------------------------------------------------------

export const ServerEventEnvelopeSchema = z.discriminatedUnion("type", [
  S2C_Welcome,
  S2C_StateSnapshot,
  S2C_Patch,
  S2C_Ack,
  S2C_Error,
  S2C_Pong,
  S2C_TerrainPatch,
  S2C_FogPatch,
  S2C_ObstacleCreated,
  S2C_ObstacleUpdated,
  S2C_ObstacleDeleted,
  S2C_MapResized,
  S2C_TokenMoved,
  S2C_Pinged,
  S2C_EffectCreated,
  S2C_EffectUpdated,
  S2C_EffectDeleted,
  S2C_Notice,
]);
export type ServerEventEnvelope = z.infer<typeof ServerEventEnvelopeSchema>;

// ---------------------------------------------------------------------------
// Encode / decode helpers
// ---------------------------------------------------------------------------

export interface DecodeResult<T> {
  ok: true;
  data: T;
}

export interface DecodeError {
  ok: false;
  error: string;
  raw: string;
}

/**
 * Decode a raw WebSocket frame into a validated ClientIntentEnvelope.
 * Returns a discriminated result — never throws.
 */
export function decodeClientEnvelope(
  raw: string
): DecodeResult<ClientIntentEnvelope> | DecodeError {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: "Invalid JSON", raw };
  }
  const result = ClientIntentEnvelopeSchema.safeParse(parsed);
  if (result.success) {
    return { ok: true, data: result.data };
  }
  return {
    ok: false,
    error: result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    raw,
  };
}

/**
 * Decode a raw WebSocket frame into a validated ServerEventEnvelope.
 * Returns a discriminated result — never throws.
 */
export function decodeServerEnvelope(
  raw: string
): DecodeResult<ServerEventEnvelope> | DecodeError {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: "Invalid JSON", raw };
  }
  const result = ServerEventEnvelopeSchema.safeParse(parsed);
  if (result.success) {
    return { ok: true, data: result.data };
  }
  return {
    ok: false,
    error: result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    raw,
  };
}

/**
 * Encode any envelope to a JSON string. Deterministic (no indentation).
 */
export function encode(envelope: ClientIntentEnvelope | ServerEventEnvelope): string {
  return JSON.stringify(envelope);
}

// ---------------------------------------------------------------------------
// Type guards
// ---------------------------------------------------------------------------

export function isClientEnvelope(v: unknown): v is ClientIntentEnvelope {
  return ClientIntentEnvelopeSchema.safeParse(v).success;
}

export function isServerEnvelope(v: unknown): v is ServerEventEnvelope {
  return ServerEventEnvelopeSchema.safeParse(v).success;
}

export function isHello(msg: ClientIntentEnvelope): msg is C2S_Hello {
  return msg.type === "HELLO";
}

export function isIntent(msg: ClientIntentEnvelope): msg is C2S_Intent {
  return msg.type === "INTENT";
}

export function isPing(msg: ClientIntentEnvelope): msg is C2S_Ping {
  return msg.type === "PING";
}

export function isResyncRequest(msg: ClientIntentEnvelope): msg is C2S_ResyncRequest {
  return msg.type === "RESYNC_REQUEST";
}

export function isWelcome(msg: ServerEventEnvelope): msg is S2C_Welcome {
  return msg.type === "WELCOME";
}

export function isStateSnapshot(msg: ServerEventEnvelope): msg is S2C_StateSnapshot {
  return msg.type === "STATE_SNAPSHOT";
}

export function isPatch(msg: ServerEventEnvelope): msg is S2C_Patch {
  return msg.type === "PATCH";
}

export function isAck(msg: ServerEventEnvelope): msg is S2C_Ack {
  return msg.type === "ACK";
}

export function isError(msg: ServerEventEnvelope): msg is S2C_Error {
  return msg.type === "ERROR";
}

export function isPong(msg: ServerEventEnvelope): msg is S2C_Pong {
  return msg.type === "PONG";
}

export function isTerrainPatch(msg: ServerEventEnvelope): msg is S2C_TerrainPatch {
  return msg.type === "TERRAIN_PATCH";
}

export function isFogPatch(msg: ServerEventEnvelope): msg is S2C_FogPatch {
  return msg.type === "FOG_PATCH";
}

export function isObstacleCreated(msg: ServerEventEnvelope): msg is S2C_ObstacleCreated {
  return msg.type === "OBSTACLE_CREATED";
}

export function isObstacleUpdated(msg: ServerEventEnvelope): msg is S2C_ObstacleUpdated {
  return msg.type === "OBSTACLE_UPDATED";
}

export function isObstacleDeleted(msg: ServerEventEnvelope): msg is S2C_ObstacleDeleted {
  return msg.type === "OBSTACLE_DELETED";
}

export function isMapResized(msg: ServerEventEnvelope): msg is S2C_MapResized {
  return msg.type === "MAP_RESIZED";
}

export function isTokenMoved(msg: ServerEventEnvelope): msg is S2C_TokenMoved {
  return msg.type === "TOKEN_MOVED";
}

export function isPinged(msg: ServerEventEnvelope): msg is S2C_Pinged {
  return msg.type === "PINGED";
}

export function isEffectCreated(msg: ServerEventEnvelope): msg is S2C_EffectCreated {
  return msg.type === "EFFECT_CREATED";
}

export function isEffectUpdated(msg: ServerEventEnvelope): msg is S2C_EffectUpdated {
  return msg.type === "EFFECT_UPDATED";
}

export function isEffectDeleted(msg: ServerEventEnvelope): msg is S2C_EffectDeleted {
  return msg.type === "EFFECT_DELETED";
}
