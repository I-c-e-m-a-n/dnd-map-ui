/**
 * MCP Map Server — Authoritative 3D Grid Simulation
 * ==================================================
 *
 * Example message flow:
 *
 *   Client                          Server
 *   ──────                          ──────
 *   HELLO {clientId, "mcp-map/2"}
 *                                   WELCOME {seq:0, sessionId, "mcp-map/2", serverTime}
 *                                   STATE_SNAPSHOT {seq:1, state}
 *
 *   INTENT {opId:"a1", "SPAWN_TOKEN", {name:"Orc", color:"#e74c3c"}}
 *                                   ACK {opId:"a1", accepted:true}
 *                                   PATCH {seq:2, [{op:"add", path:"/tokens/...", value:{...}}]}
 *
 *   INTENT {opId:"b2", "MOVE_TOKEN", {id:"...", to:{x:3,y:4,z:0}}}
 *                                   ACK {opId:"b2", accepted:true}
 *                                   PATCH {seq:3, [{op:"replace", path:"/tokens/.../pos", value:{x:3,y:4,z:0}}]}
 *
 *   INTENT {opId:"c3", "MOVE_TOKEN", {id:"...", to:{x:3,y:5,z:1}}}
 *                                   ACK {opId:"c3", accepted:false, reason:"MOVE_NO_FLY"}
 *
 *   PING {ts:170760000}
 *                                   PONG {ts:170760000}
 *
 *   RESYNC_REQUEST {lastSeqSeen:2}
 *                                   STATE_SNAPSHOT {seq:4, state}
 */

import { WebSocketServer, WebSocket } from "ws";
import { nanoid } from "nanoid";
import {
  PROTOCOL_VERSION,
  RejectReason,
  ErrorCode,
  decodeClientEnvelope,
  encode,
  type ServerEventEnvelope,
  type PatchOp,
  type C2S_Hello,
  type C2S_Intent,
} from "@dnd-map/shared";
import { GameState, type Vec3, type Obstacle, type TokenShape, TOKEN_SHAPES } from "./game-state.js";
import { parseTextCommand, type ParsedCommand } from "./text-command.js";
import { EffectStore, type Effect } from "./effects.js";
import { MaterialsRegistry } from "./materials.js";
import { generateMap, randomSeed } from "./procgen/index.js";
import { MapSpecSchema } from "@dnd-map/shared";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export interface ServerConfig {
  port: number;
  mapWidth: number;
  mapHeight: number;
  mapDepth: number;
  idempotencyWindowSize: number;
}

const DEFAULT_CONFIG: ServerConfig = {
  port: 9090,
  mapWidth: 20,
  mapHeight: 15,
  mapDepth: 4,
  idempotencyWindowSize: 256,
};

// ---------------------------------------------------------------------------
// Session state
// ---------------------------------------------------------------------------

interface Session {
  ws: WebSocket;
  sessionId: string;
  clientId: string;
  /** Sliding window of recently-seen opIds for idempotency. */
  recentOpIds: Map<string, ServerEventEnvelope>;
}

// ---------------------------------------------------------------------------
// MapServer
// ---------------------------------------------------------------------------

export class MapServer {
  readonly config: ServerConfig;
  readonly game: GameState;
  readonly effects: EffectStore;
  readonly materials: MaterialsRegistry;

  private wss: WebSocketServer | null = null;
  private seq = 0;
  private sessions = new Map<string, Session>();

  constructor(config?: Partial<ServerConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.game = new GameState(
      this.config.mapWidth,
      this.config.mapHeight,
      this.config.mapDepth
    );
    this.effects = new EffectStore();
    this.effects.onExpired = (expired) => this.onEffectsExpired(expired);
    this.materials = new MaterialsRegistry();
  }

  // -----------------------------------------------------------------------
  // Lifecycle
  // -----------------------------------------------------------------------

  start(): Promise<void> {
    return new Promise((resolve) => {
      this.wss = new WebSocketServer({ port: this.config.port });
      this.wss.on("listening", () => {
        console.log(`[mcp-map] listening on ws://localhost:${this.config.port}`);
        console.log(`[mcp-map] grid ${this.config.mapWidth}x${this.config.mapHeight}x${this.config.mapDepth}`);
        this.effects.start();
        resolve();
      });
      this.wss.on("connection", (ws) => this.onConnection(ws));
      this.wss.on("error", (err) => console.error("[mcp-map] server error:", err.message));
    });
  }

  stop(): Promise<void> {
    return new Promise((resolve) => {
      this.effects.stop();
      if (!this.wss) return resolve();
      for (const s of this.sessions.values()) {
        s.ws.close(1001, "server shutting down");
      }
      this.sessions.clear();
      this.wss.close(() => {
        this.wss = null;
        resolve();
      });
    });
  }

  // -----------------------------------------------------------------------
  // Connection handling
  // -----------------------------------------------------------------------

  private onConnection(ws: WebSocket): void {
    let session: Session | null = null;

    ws.on("message", (data) => {
      const raw = typeof data === "string" ? data : data.toString("utf-8");
      const decoded = decodeClientEnvelope(raw);

      if (!decoded.ok) {
        this.send(ws, {
          type: "ERROR",
          code: ErrorCode.PARSE_ERROR,
          message: decoded.error,
        });
        return;
      }

      const msg = decoded.data;

      // ------ Before HELLO, only HELLO is accepted ------
      if (!session) {
        if (msg.type !== "HELLO") {
          this.send(ws, {
            type: "ERROR",
            code: ErrorCode.UNKNOWN_TYPE,
            message: "Expected HELLO as first message",
          });
          return;
        }
        session = this.handleHello(ws, msg);
        return;
      }

      // ------ Post-HELLO message routing ------
      switch (msg.type) {
        case "HELLO":
          this.send(ws, {
            type: "ERROR",
            code: ErrorCode.UNKNOWN_TYPE,
            message: "Already connected; HELLO not expected again",
          });
          break;
        case "INTENT":
          this.handleIntent(session, msg);
          break;
        case "PING":
          this.send(ws, { type: "PONG", ts: msg.ts });
          break;
        case "RESYNC_REQUEST":
          this.handleResync(session);
          break;
      }
    });

    ws.on("close", () => {
      if (session) {
        console.log(`[mcp-map] session ${session.sessionId} disconnected`);
        this.sessions.delete(session.sessionId);
        this.effects.clearSession(session.sessionId);
      }
    });

    ws.on("error", (err) => {
      console.error("[mcp-map] ws error:", err.message);
    });
  }

  // -----------------------------------------------------------------------
  // HELLO → WELCOME + STATE_SNAPSHOT
  // -----------------------------------------------------------------------

  private handleHello(ws: WebSocket, msg: C2S_Hello): Session | null {
    if (msg.protocolVersion !== PROTOCOL_VERSION) {
      this.send(ws, {
        type: "ERROR",
        code: ErrorCode.VERSION_MISMATCH,
        message: `Server requires ${PROTOCOL_VERSION}, got ${msg.protocolVersion}`,
      });
      ws.close(1002, "version mismatch");
      return null;
    }

    const sessionId = nanoid(16);
    const session: Session = {
      ws,
      sessionId,
      clientId: msg.clientId,
      recentOpIds: new Map(),
    };
    this.sessions.set(sessionId, session);

    console.log(`[mcp-map] session ${sessionId} hello from client ${msg.clientId}`);

    // WELCOME (seq 0)
    this.send(ws, {
      type: "WELCOME",
      seq: 0,
      sessionId,
      protocolVersion: PROTOCOL_VERSION,
      serverTime: Date.now(),
    });

    // STATE_SNAPSHOT (seq 1+)
    this.sendSnapshot(session);

    return session;
  }

  // -----------------------------------------------------------------------
  // RESYNC
  // -----------------------------------------------------------------------

  private handleResync(session: Session): void {
    console.log(`[mcp-map] session ${session.sessionId} requested resync`);
    this.sendSnapshot(session);
  }

  // -----------------------------------------------------------------------
  // INTENT routing
  // -----------------------------------------------------------------------

  private handleIntent(session: Session, msg: C2S_Intent): void {
    // Idempotency check
    const cached = session.recentOpIds.get(msg.opId);
    if (cached) {
      console.log(`[mcp-map] duplicate opId ${msg.opId}, replaying cached ACK`);
      this.send(session.ws, cached);
      return;
    }

    let ack: ServerEventEnvelope;

    switch (msg.intentType) {
      case "SPAWN_TOKEN":
        ack = this.intentSpawnToken(session, msg);
        break;
      case "MOVE_TOKEN":
        ack = this.intentMoveToken(session, msg);
        break;
      case "CREATE_BLOCK":
        ack = this.intentCreateBlock(session, msg);
        break;
      case "CLEAR_BLOCK":
        ack = this.intentClearBlock(session, msg);
        break;
      case "SET_TOKEN_FLY":
        ack = this.intentSetTokenFly(session, msg);
        break;
      case "SET_TOKEN_SIZE":
        ack = this.intentSetTokenSize(session, msg);
        break;
      case "UPDATE_TOKEN":
        ack = this.intentUpdateToken(session, msg);
        break;
      case "DELETE_TOKEN":
        ack = this.intentDeleteToken(session, msg);
        break;
      case "TEXT_COMMAND":
        ack = this.intentTextCommand(session, msg);
        break;
      case "PAINT_TERRAIN":
        ack = this.intentPaintTerrain(session, msg);
        break;
      case "REGISTER_TERRAIN_COLOR":
        ack = this.intentRegisterTerrainColor(session, msg);
        break;
      case "FOG_PAINT":
        ack = this.intentFogPaint(session, msg);
        break;
      case "CREATE_OBSTACLE":
        ack = this.intentCreateObstacle(session, msg);
        break;
      case "UPDATE_OBSTACLE":
        ack = this.intentUpdateObstacle(session, msg);
        break;
      case "DELETE_OBSTACLE":
        ack = this.intentDeleteObstacle(session, msg);
        break;
      case "RESIZE_MAP":
        ack = this.intentResizeMap(session, msg);
        break;
      case "MOVE_TOKEN_DIR":
        ack = this.intentMoveTokenDir(session, msg);
        break;
      case "PING_CELL":
        ack = this.intentPingCell(session, msg);
        break;
      case "CREATE_EFFECT":
        ack = this.intentCreateEffect(session, msg);
        break;
      case "UPDATE_EFFECT":
        ack = this.intentUpdateEffect(session, msg);
        break;
      case "DELETE_EFFECT":
        ack = this.intentDeleteEffect(session, msg);
        break;
      case "LOAD_MAP":
        ack = this.intentLoadMap(session, msg);
        break;
      case "NEW_MAP":
        ack = this.intentNewMap(session, msg);
        break;
      case "GENERATE_MAP":
        ack = this.intentGenerateMap(session, msg);
        break;
      case "REQUEST_PERF_STATS":
        ack = this.intentPerfStats(session, msg);
        break;
      default:
        ack = {
          type: "ACK",
          opId: msg.opId,
          accepted: false,
          reason: RejectReason.INVALID_PAYLOAD,
        };
        this.send(session.ws, ack);
        this.cacheOp(session, msg.opId, ack);
        return;
    }

    this.cacheOp(session, msg.opId, ack);
  }

  // -----------------------------------------------------------------------
  // Intent: SPAWN_TOKEN
  // -----------------------------------------------------------------------

  private intentSpawnToken(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as { name?: string; color?: string; fly?: boolean; at?: Partial<Vec3>; sizeFt?: number };

    if (!p.name || typeof p.name !== "string") {
      const ack: ServerEventEnvelope = {
        type: "ACK",
        opId: msg.opId,
        accepted: false,
        reason: RejectReason.INVALID_PAYLOAD,
      };
      this.send(session.ws, ack);
      return ack;
    }

    const result = this.game.spawnToken({
      name: p.name,
      color: typeof p.color === "string" ? p.color : "#e74c3c",
      fly: p.fly ?? false,
      at: p.at,
      sizeFt: typeof p.sizeFt === "number" ? p.sizeFt : undefined,
    });

    if (!result.accepted) {
      const ack: ServerEventEnvelope = {
        type: "ACK",
        opId: msg.opId,
        accepted: false,
        reason: result.reason,
      };
      this.send(session.ws, ack);
      return ack;
    }

    const token = result.token!;

    // ACK to sender
    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    // PATCH to all sessions
    this.broadcastPatch([
      { op: "add", path: `/tokens/${token.id}`, value: token },
    ]);

    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: MOVE_TOKEN
  // -----------------------------------------------------------------------

  private intentMoveToken(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as { id?: string; tokenId?: string; to?: Partial<Vec3> };
    // Accept both `tokenId` (UI client) and `id` (legacy/smoke) for compat
    const resolvedId = p.tokenId ?? p.id;

    if (!resolvedId || typeof resolvedId !== "string" || !p.to) {
      const ack: ServerEventEnvelope = {
        type: "ACK",
        opId: msg.opId,
        accepted: false,
        reason: RejectReason.INVALID_PAYLOAD,
      };
      this.send(session.ws, ack);
      return ack;
    }

    const to: Vec3 = {
      x: typeof p.to.x === "number" ? p.to.x : 0,
      y: typeof p.to.y === "number" ? p.to.y : 0,
      z: typeof p.to.z === "number" ? p.to.z : 0,
    };

    const result = this.game.moveToken(resolvedId, to);

    if (!result.accepted) {
      const ack: ServerEventEnvelope = {
        type: "ACK",
        opId: msg.opId,
        accepted: false,
        reason: result.reason,
      };
      this.send(session.ws, ack);

      // Authoritative snap-back: tell all clients the token's real position
      const token = this.game.tokens.get(resolvedId);
      if (token) {
        this.broadcastPatch([
          { op: "replace", path: `/tokens/${resolvedId}/pos`, value: token.pos },
        ]);
      }

      return ack;
    }

    // ACK to sender
    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    // PATCH to all sessions
    this.broadcastPatch([
      { op: "replace", path: `/tokens/${resolvedId}/pos`, value: to },
    ]);

    // Emit condition notices for destination terrain
    this.emitConditionNotices(resolvedId, to);

    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: CREATE_BLOCK / CLEAR_BLOCK
  // -----------------------------------------------------------------------

  private intentCreateBlock(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as { x?: number; y?: number; z?: number };
    const x = typeof p.x === "number" ? p.x : -1;
    const y = typeof p.y === "number" ? p.y : -1;
    const z = typeof p.z === "number" ? p.z : -1;

    if (!this.game.inBoundsHalfStep({ x, y, z })) {
      const ack: ServerEventEnvelope = {
        type: "ACK",
        opId: msg.opId,
        accepted: false,
        reason: RejectReason.MOVE_OUT_OF_BOUNDS,
      };
      this.send(session.ws, ack);
      return ack;
    }

    this.game.createBlock(x, y, z);
    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    this.broadcastPatch([
      { op: "add", path: `/blocked/${x},${y},${z}`, value: true },
    ]);

    return ack;
  }

  private intentClearBlock(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as { x?: number; y?: number; z?: number };
    const x = typeof p.x === "number" ? p.x : -1;
    const y = typeof p.y === "number" ? p.y : -1;
    const z = typeof p.z === "number" ? p.z : -1;

    this.game.clearBlock(x, y, z);
    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    this.broadcastPatch([
      { op: "remove", path: `/blocked/${x},${y},${z}` },
    ]);

    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: SET_TOKEN_FLY
  // -----------------------------------------------------------------------

  private intentSetTokenFly(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as { id?: string; fly?: boolean };

    if (!p.id || typeof p.id !== "string" || typeof p.fly !== "boolean") {
      const ack: ServerEventEnvelope = {
        type: "ACK",
        opId: msg.opId,
        accepted: false,
        reason: RejectReason.INVALID_PAYLOAD,
      };
      this.send(session.ws, ack);
      return ack;
    }

    const result = this.game.setTokenFly(p.id, p.fly);

    if (!result.accepted) {
      const ack: ServerEventEnvelope = {
        type: "ACK",
        opId: msg.opId,
        accepted: false,
        reason: result.reason,
      };
      this.send(session.ws, ack);
      return ack;
    }

    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    this.broadcastPatch([
      { op: "replace", path: `/tokens/${p.id}/fly`, value: p.fly },
    ]);

    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: SET_TOKEN_SIZE
  // -----------------------------------------------------------------------

  private intentSetTokenSize(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as { id?: string; sizeFt?: number };

    if (!p.id || typeof p.id !== "string" || typeof p.sizeFt !== "number") {
      const ack: ServerEventEnvelope = {
        type: "ACK",
        opId: msg.opId,
        accepted: false,
        reason: RejectReason.INVALID_PAYLOAD,
      };
      this.send(session.ws, ack);
      return ack;
    }

    const result = this.game.setTokenSize(p.id, p.sizeFt);

    if (!result.accepted) {
      const ack: ServerEventEnvelope = {
        type: "ACK",
        opId: msg.opId,
        accepted: false,
        reason: result.reason,
      };
      this.send(session.ws, ack);
      return ack;
    }

    const token = this.game.tokens.get(p.id)!;
    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    this.broadcastPatch([
      { op: "replace", path: `/tokens/${p.id}/sizeFt`, value: token.sizeFt },
    ]);

    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: UPDATE_TOKEN (name, color, shape, jump)
  // -----------------------------------------------------------------------

  private intentUpdateToken(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as { id?: string; name?: string; color?: string; shape?: string; jump?: number };

    if (!p.id || typeof p.id !== "string") {
      const ack: ServerEventEnvelope = {
        type: "ACK",
        opId: msg.opId,
        accepted: false,
        reason: RejectReason.INVALID_PAYLOAD,
      };
      this.send(session.ws, ack);
      return ack;
    }

    // Validate shape if provided
    const shape = typeof p.shape === "string" && TOKEN_SHAPES.includes(p.shape as TokenShape)
      ? (p.shape as TokenShape)
      : undefined;

    const updates: { name?: string; color?: string; shape?: TokenShape; jump?: number } = {};
    if (typeof p.name === "string" && p.name.length > 0) updates.name = p.name;
    if (typeof p.color === "string") updates.color = p.color;
    if (shape) updates.shape = shape;
    if (typeof p.jump === "number") updates.jump = p.jump;

    const result = this.game.updateToken(p.id, updates);

    if (!result.accepted) {
      const ack: ServerEventEnvelope = {
        type: "ACK",
        opId: msg.opId,
        accepted: false,
        reason: result.reason,
      };
      this.send(session.ws, ack);
      return ack;
    }

    const token = this.game.tokens.get(p.id)!;
    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    // Broadcast all changed fields
    const patches: PatchOp[] = [];
    if (updates.name !== undefined) {
      patches.push({ op: "replace", path: `/tokens/${p.id}/name`, value: token.name });
    }
    if (updates.color !== undefined) {
      patches.push({ op: "replace", path: `/tokens/${p.id}/color`, value: token.color });
    }
    if (updates.shape !== undefined) {
      patches.push({ op: "replace", path: `/tokens/${p.id}/shape`, value: token.shape });
    }
    if (updates.jump !== undefined) {
      patches.push({ op: "replace", path: `/tokens/${p.id}/jump`, value: token.jump });
    }
    if (patches.length > 0) {
      this.broadcastPatch(patches);
    }

    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: DELETE_TOKEN
  // -----------------------------------------------------------------------

  private intentDeleteToken(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as { id?: string };

    if (!p.id || typeof p.id !== "string") {
      const ack: ServerEventEnvelope = {
        type: "ACK",
        opId: msg.opId,
        accepted: false,
        reason: RejectReason.INVALID_PAYLOAD,
      };
      this.send(session.ws, ack);
      return ack;
    }

    const result = this.game.deleteToken(p.id);

    if (!result.accepted) {
      const ack: ServerEventEnvelope = {
        type: "ACK",
        opId: msg.opId,
        accepted: false,
        reason: result.reason,
      };
      this.send(session.ws, ack);
      return ack;
    }

    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    this.broadcastPatch([
      { op: "remove", path: `/tokens/${p.id}` },
    ]);

    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: TEXT_COMMAND
  // -----------------------------------------------------------------------

  private intentTextCommand(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as { text?: string; selectedTokenId?: string };

    if (!p.text || typeof p.text !== "string") {
      const ack: ServerEventEnvelope = {
        type: "ACK",
        opId: msg.opId,
        accepted: false,
        reason: RejectReason.INVALID_PAYLOAD,
      };
      this.send(session.ws, ack);
      return ack;
    }

    const parsed = parseTextCommand(p.text, p.selectedTokenId ?? null);

    if (!parsed.ok) {
      const ack: ServerEventEnvelope = {
        type: "ACK",
        opId: msg.opId,
        accepted: false,
        reason: RejectReason.COMMAND_PARSE_ERROR,
      };
      // Attach human-readable error as extra field (not in Zod schema but
      // survives JSON round-trip since client doesn't strip unknown keys)
      (ack as Record<string, unknown>).message = parsed.error;
      this.send(session.ws, ack);
      return ack;
    }

    return this.executeCommand(session, msg.opId, parsed.command);
  }

  private executeCommand(
    session: Session,
    opId: string,
    command: ParsedCommand
  ): ServerEventEnvelope {
    switch (command.cmd) {
      case "spawn": {
        const result = this.game.spawnToken({
          name: command.name,
          color: command.color,
          fly: false,
          at: command.at,
        });
        if (!result.accepted) {
          const ack: ServerEventEnvelope = {
            type: "ACK",
            opId,
            accepted: false,
            reason: result.reason,
          };
          this.send(session.ws, ack);
          return ack;
        }
        const token = result.token!;
        const ack: ServerEventEnvelope = { type: "ACK", opId, accepted: true };
        this.send(session.ws, ack);
        this.broadcastPatch([
          { op: "add", path: `/tokens/${token.id}`, value: token },
        ]);
        return ack;
      }

      case "fly": {
        const result = this.game.setTokenFly(command.tokenId, command.value);
        if (!result.accepted) {
          const ack: ServerEventEnvelope = {
            type: "ACK",
            opId,
            accepted: false,
            reason: result.reason,
          };
          this.send(session.ws, ack);
          return ack;
        }
        const ack: ServerEventEnvelope = { type: "ACK", opId, accepted: true };
        this.send(session.ws, ack);
        this.broadcastPatch([
          { op: "replace", path: `/tokens/${command.tokenId}/fly`, value: command.value },
        ]);
        return ack;
      }

      case "block": {
        const pos: Vec3 = { x: command.x, y: command.y, z: command.z };
        if (!this.game.inBounds(pos)) {
          const ack: ServerEventEnvelope = {
            type: "ACK",
            opId,
            accepted: false,
            reason: RejectReason.MOVE_OUT_OF_BOUNDS,
          };
          this.send(session.ws, ack);
          return ack;
        }
        this.game.createBlock(command.x, command.y, command.z);
        const ack: ServerEventEnvelope = { type: "ACK", opId, accepted: true };
        this.send(session.ws, ack);
        this.broadcastPatch([
          { op: "add", path: `/blocked/${command.x},${command.y},${command.z}`, value: true },
        ]);
        return ack;
      }

      case "unblock": {
        this.game.clearBlock(command.x, command.y, command.z);
        const ack: ServerEventEnvelope = { type: "ACK", opId, accepted: true };
        this.send(session.ws, ack);
        this.broadcastPatch([
          { op: "remove", path: `/blocked/${command.x},${command.y},${command.z}` },
        ]);
        return ack;
      }

      case "kill": {
        const result = this.game.deleteToken(command.tokenId);
        if (!result.accepted) {
          const ack: ServerEventEnvelope = {
            type: "ACK",
            opId,
            accepted: false,
            reason: result.reason,
          };
          this.send(session.ws, ack);
          return ack;
        }
        const ack: ServerEventEnvelope = { type: "ACK", opId, accepted: true };
        this.send(session.ws, ack);
        this.broadcastPatch([
          { op: "remove", path: `/tokens/${command.tokenId}` },
        ]);
        return ack;
      }

      case "tp": {
        const to: Vec3 = { x: command.x, y: command.y, z: command.z };
        const result = this.game.teleportToken(command.tokenId, to);
        if (!result.accepted) {
          const ack: ServerEventEnvelope = {
            type: "ACK",
            opId,
            accepted: false,
            reason: result.reason,
          };
          this.send(session.ws, ack);
          return ack;
        }
        const ack: ServerEventEnvelope = { type: "ACK", opId, accepted: true };
        this.send(session.ws, ack);
        this.broadcastPatch([
          { op: "replace", path: `/tokens/${command.tokenId}/pos`, value: to },
        ]);
        return ack;
      }

      case "tp_near": {
        // Resolve target token by exact name (case-sensitive)
        const target = this.game.findTokenByName(command.targetName);
        if (!target) {
          const ack: ServerEventEnvelope = {
            type: "ACK",
            opId,
            accepted: false,
            reason: RejectReason.TOKEN_NOT_FOUND,
          };
          (ack as Record<string, unknown>).message =
            `No token named "${command.targetName}" found (case-sensitive)`;
          this.send(session.ws, ack);
          return ack;
        }
        // Cannot teleport to self
        if (target.id === command.tokenId) {
          const ack: ServerEventEnvelope = {
            type: "ACK",
            opId,
            accepted: false,
            reason: RejectReason.INVALID_PAYLOAD,
          };
          (ack as Record<string, unknown>).message = "Cannot teleport a token to itself";
          this.send(session.ws, ack);
          return ack;
        }
        // Find nearest empty adjacent cell (x/y first, then z)
        const landing = this.game.findNearestEmptyAdjacent(target.pos, command.tokenId);
        if (!landing) {
          const ack: ServerEventEnvelope = {
            type: "ACK",
            opId,
            accepted: false,
            reason: RejectReason.MOVE_BLOCKED,
          };
          (ack as Record<string, unknown>).message =
            `No empty cell adjacent to ${command.targetName}`;
          this.send(session.ws, ack);
          return ack;
        }
        const result = this.game.teleportToken(command.tokenId, landing);
        if (!result.accepted) {
          const ack: ServerEventEnvelope = {
            type: "ACK",
            opId,
            accepted: false,
            reason: result.reason,
          };
          this.send(session.ws, ack);
          return ack;
        }
        const ack: ServerEventEnvelope = { type: "ACK", opId, accepted: true };
        this.send(session.ws, ack);
        this.broadcastPatch([
          { op: "replace", path: `/tokens/${command.tokenId}/pos`, value: landing },
        ]);
        return ack;
      }
    }
  }

  // -----------------------------------------------------------------------
  // Intent: NEW_MAP — reset game state to empty map
  // -----------------------------------------------------------------------

  private intentNewMap(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    this.game.reset();
    this.effects.clear();

    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    // Broadcast fresh snapshot to all clients
    for (const s of this.sessions.values()) {
      this.sendSnapshot(s);
    }

    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: LOAD_MAP — replace entire game state from a saved snapshot
  // -----------------------------------------------------------------------

  private intentLoadMap(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as Record<string, unknown>;

    if (!p.snapshot || typeof p.snapshot !== "object") {
      const ack: ServerEventEnvelope = {
        type: "ACK",
        opId: msg.opId,
        accepted: false,
        reason: RejectReason.INVALID_PAYLOAD,
      };
      this.send(session.ws, ack);
      return ack;
    }

    try {
      this.game.loadFromSnapshot(p.snapshot as any);
    } catch (err) {
      const ack: ServerEventEnvelope = {
        type: "ACK",
        opId: msg.opId,
        accepted: false,
        reason: "LOAD_FAILED" as any,
      };
      this.send(session.ws, ack);
      return ack;
    }

    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    // Broadcast the new snapshot to all connected clients
    for (const s of this.sessions.values()) {
      this.sendSnapshot(s);
    }

    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: REGISTER_TERRAIN_COLOR
  // -----------------------------------------------------------------------

  private intentRegisterTerrainColor(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as { color?: string };

    if (!p.color || typeof p.color !== "string") {
      const ack: ServerEventEnvelope = {
        type: "ACK",
        opId: msg.opId,
        accepted: false,
        reason: RejectReason.INVALID_PAYLOAD,
      };
      this.send(session.ws, ack);
      return ack;
    }

    const index = this.game.registerTerrainColor(p.color);

    if (index < 0) {
      const ack: ServerEventEnvelope = {
        type: "ACK",
        opId: msg.opId,
        accepted: false,
        reason: "PALETTE_FULL" as any,
      };
      this.send(session.ws, ack);
      return ack;
    }

    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    // Attach the allocated index so client knows which terrainType to use
    (ack as Record<string, unknown>).terrainIndex = index;
    this.send(session.ws, ack);

    // Broadcast the new color mapping to all clients
    this.broadcastPatch([
      { op: "add", path: `/customTerrainColors/${index}`, value: p.color },
    ]);

    return ack;
  }

  // -----------------------------------------------------------------------
  // Sending helpers
  // -----------------------------------------------------------------------

  private nextSeq(): number {
    return ++this.seq;
  }

  private send(ws: WebSocket, msg: ServerEventEnvelope): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(encode(msg));
    }
  }

  private sendSnapshot(session: Session): void {
    const snap = this.game.snapshot();
    // Wrap snapshot into a Scene-like object for the STATE_SNAPSHOT envelope.
    // The protocol STATE_SNAPSHOT.state expects a Scene; we construct a
    // lightweight Scene from the 3D game state.
    const sceneState = {
      id: "main",
      name: `Map ${this.game.meta.w}x${this.game.meta.h}x${this.game.meta.d}`,
      grid: {
        cellPx: 70,
        cols: this.game.meta.w,
        rows: this.game.meta.h,
        color: "#2a2a2a",
      },
      tokens: snap.tokens.map((t) => ({
        id: t.id,
        label: t.name,
        x: t.pos.x,
        y: t.pos.y,
        width: 1,
        height: 1,
        color: t.color,
        layer: "tokens" as const,
        visible: true,
        conditions: [],
      })),
      walls: [],
      fog: { mode: "hidden" as const, revealedRects: [] },
      bgColor: "#1a1a2e",
      version: this.seq,
    };

    const envelope: ServerEventEnvelope = {
      type: "STATE_SNAPSHOT",
      seq: this.nextSeq(),
      state: sceneState,
    };
    // Attach full 3D game state including v2 data (terrain, fog, obstacles, effects).
    // The v0 Scene shape above is kept for protocol schema compat.
    (envelope as Record<string, unknown>).gameState = {
      ...snap,
      effects: this.effects.snapshot(),
      materials: this.materials.snapshot(),
    };
    this.send(session.ws, envelope);
  }

  private broadcastPatch(ops: PatchOp[]): void {
    const envelope: ServerEventEnvelope = {
      type: "PATCH",
      seq: this.nextSeq(),
      patch: ops,
    };
    for (const s of this.sessions.values()) {
      this.send(s.ws, envelope);
    }
  }

  // -----------------------------------------------------------------------
  // Intent: PAINT_TERRAIN
  // -----------------------------------------------------------------------

  private intentPaintTerrain(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as {
      z?: number;
      terrainType?: number;
      mode?: string;
      cells?: { x: number; y: number }[];
      rect?: { x0: number; y0: number; x1: number; y1: number };
      seed?: { x: number; y: number };
    };

    const z = typeof p.z === "number" ? p.z : 0;
    const terrainType = typeof p.terrainType === "number" ? p.terrainType : 0;
    const mode = p.mode ?? "brush";

    let updates: { x: number; y: number; terrainType: number }[] | null = null;

    switch (mode) {
      case "brush":
        if (!Array.isArray(p.cells)) {
          return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
        }
        updates = this.game.paintTerrainBrush(z, terrainType, p.cells);
        break;
      case "rect":
        if (!p.rect) {
          return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
        }
        updates = this.game.paintTerrainRect(z, terrainType, p.rect.x0, p.rect.y0, p.rect.x1, p.rect.y1);
        break;
      case "fill":
        if (!p.seed) {
          return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
        }
        updates = this.game.paintTerrainFill(z, terrainType, p.seed.x, p.seed.y);
        if (updates === null) {
          return this.ackReject(session, msg.opId, RejectReason.BUDGET_EXCEEDED);
        }
        break;
      default:
        return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
    }

    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    if (updates.length > 0) {
      this.broadcastEvent({
        type: "TERRAIN_PATCH",
        seq: this.nextSeq(),
        z,
        updates,
      } as ServerEventEnvelope);
    }

    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: FOG_PAINT
  // -----------------------------------------------------------------------

  private intentFogPaint(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as {
      z?: number;
      reveal?: boolean;
      visibility?: "reveal" | "hide";
      mode?: string;
      cells?: { x: number; y: number }[];
      rect?: { x0: number; y0: number; x1: number; y1: number };
    };

    const z = typeof p.z === "number" ? p.z : 0;
    // Accept both 'visibility' (protocol v2) and 'reveal' (legacy boolean)
    const reveal = p.visibility != null ? p.visibility === "reveal" : (p.reveal ?? true);
    const mode = p.mode ?? "brush";

    let updates: { x: number; y: number; visible: boolean }[];

    switch (mode) {
      case "brush":
        if (!Array.isArray(p.cells)) {
          return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
        }
        updates = this.game.paintFogBrush(z, reveal, p.cells);
        break;
      case "rect":
        if (!p.rect) {
          return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
        }
        updates = this.game.paintFogRect(z, reveal, p.rect.x0, p.rect.y0, p.rect.x1, p.rect.y1);
        break;
      default:
        return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
    }

    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    if (updates.length > 0) {
      this.broadcastEvent({
        type: "FOG_PATCH",
        seq: this.nextSeq(),
        z,
        updates,
      } as ServerEventEnvelope);
    }

    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: CREATE_OBSTACLE
  // -----------------------------------------------------------------------

  private intentCreateObstacle(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as {
      pos?: Vec3;
      size?: { w: number; h: number; d: number };
      kind?: string;
    };

    if (!p.pos || !p.size || !p.kind) {
      return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
    }

    // Validate obstacle size caps (min 0.5, max 50 per axis)
    if (p.size.w < 0.5 || p.size.h < 0.5 || p.size.d < 0.5 ||
        p.size.w > 50 || p.size.h > 50 || p.size.d > 50) {
      return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
    }

    const result = this.game.createObstacle(p.pos, p.size, p.kind);

    if (!result.accepted) {
      return this.ackReject(session, msg.opId, result.reason);
    }

    const obstacle = result.obstacle!;
    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    this.broadcastEvent({
      type: "OBSTACLE_CREATED",
      seq: this.nextSeq(),
      obstacle,
    } as ServerEventEnvelope);

    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: UPDATE_OBSTACLE
  // -----------------------------------------------------------------------

  private intentUpdateObstacle(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as {
      id?: string;
      pos?: Vec3;
      size?: { w: number; h: number; d: number };
      kind?: string;
    };

    const obstacleId = p.id;
    if (!obstacleId || typeof obstacleId !== "string") {
      return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
    }

    // Validate obstacle size caps (min 1, max 50 per axis)
    if (p.size && (p.size.w < 0.5 || p.size.h < 0.5 || p.size.d < 0.5 ||
        p.size.w > 50 || p.size.h > 50 || p.size.d > 50)) {
      return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
    }

    const result = this.game.updateObstacle(obstacleId, {
      pos: p.pos,
      size: p.size,
      kind: p.kind,
    });

    if (!result.accepted) {
      return this.ackReject(session, msg.opId, result.reason);
    }

    const obstacle = result.obstacle!;
    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    this.broadcastEvent({
      type: "OBSTACLE_UPDATED",
      seq: this.nextSeq(),
      obstacle,
    } as ServerEventEnvelope);

    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: DELETE_OBSTACLE
  // -----------------------------------------------------------------------

  private intentDeleteObstacle(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as { id?: string };

    const obstacleId = p.id;
    if (!obstacleId || typeof obstacleId !== "string") {
      return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
    }

    const result = this.game.deleteObstacle(obstacleId);

    if (!result.accepted) {
      return this.ackReject(session, msg.opId, result.reason);
    }

    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    this.broadcastEvent({
      type: "OBSTACLE_DELETED",
      seq: this.nextSeq(),
      id: obstacleId,
    } as ServerEventEnvelope);

    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: RESIZE_MAP
  // -----------------------------------------------------------------------

  private intentResizeMap(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as {
      w?: number;
      h?: number;
      d?: number;
      anchor?: "origin" | "center";
      preserve?: "crop" | "expand_with_default";
      defaultTerrain?: number;
    };

    if (
      typeof p.w !== "number" || typeof p.h !== "number" ||
      p.w < 1 || p.h < 1
    ) {
      return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
    }

    const d = typeof p.d === "number" ? p.d : this.game.meta.d;
    const anchor = p.anchor ?? "origin";
    const preserve = p.preserve ?? "crop";
    const defaultTerrain = typeof p.defaultTerrain === "number" ? p.defaultTerrain : 0;

    const ok = this.game.resizeMap(p.w, p.h, d, anchor, preserve, defaultTerrain);

    if (!ok) {
      return this.ackReject(session, msg.opId, RejectReason.RESIZE_TOO_LARGE);
    }

    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    // After resize, broadcast MAP_RESIZED event with new dimensions
    this.broadcastEvent({
      type: "MAP_RESIZED",
      seq: this.nextSeq(),
      meta: { ...this.game.meta },
    } as ServerEventEnvelope);

    // Then send a fresh snapshot to all clients so they get the new terrain/fog arrays
    for (const s of this.sessions.values()) {
      this.sendSnapshot(s);
    }

    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: MOVE_TOKEN_DIR
  // -----------------------------------------------------------------------

  private intentMoveTokenDir(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as {
      id?: string;
      dir?: { dx: number; dy: number; dz: number };
      jumpHeight?: number;
      cause?: "keys" | "drag" | "text";
    };

    const tokenId = p.id;
    if (!tokenId || typeof tokenId !== "string" || !p.dir) {
      return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
    }

    const result = this.game.moveTokenDir(tokenId, p.dir, p.jumpHeight);

    if (!result.accepted) {
      const ack = this.ackReject(session, msg.opId, result.reason);

      // Authoritative snap-back on failed move
      const token = this.game.tokens.get(tokenId);
      if (token) {
        this.broadcastPatch([
          { op: "replace", path: `/tokens/${tokenId}/pos`, value: token.pos },
        ]);
      }

      return ack;
    }

    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    // Broadcast TOKEN_MOVED domain event with cause + jump info
    const cause = p.cause ?? "keys";
    this.broadcastEvent({
      type: "TOKEN_MOVED",
      seq: this.nextSeq(),
      id: tokenId,
      to: result.to,
      cause,
      jumped: result.jumped,
    } as ServerEventEnvelope);

    // Also broadcast a PATCH for clients that only understand PATCH
    this.broadcastPatch([
      { op: "replace", path: `/tokens/${tokenId}/pos`, value: result.to },
    ]);

    // Emit condition notices for destination terrain
    this.emitConditionNotices(tokenId, result.to);

    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: PING_CELL
  // -----------------------------------------------------------------------

  private intentPingCell(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as { cell?: Vec3; style?: string };

    if (!p.cell) {
      return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
    }

    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    const style = (p.style === "danger" || p.style === "info") ? p.style : "default" as const;
    this.broadcastEvent({
      type: "PINGED",
      seq: this.nextSeq(),
      at: p.cell,
      style,
      by: session.clientId,
    } as ServerEventEnvelope);

    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: CREATE_EFFECT
  // -----------------------------------------------------------------------

  private intentCreateEffect(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as {
      kind?: string;
      ownerId?: string;
      anchor?: any;
      shape?: any;
      style?: any;
      ttlMs?: number;
      phase?: string;
      flags?: any;
    };

    if (!p.kind || !p.anchor || !p.shape || !p.style) {
      return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
    }

    const result = this.effects.create(
      {
        kind: p.kind,
        ownerId: p.ownerId,
        anchor: p.anchor,
        shape: p.shape,
        style: p.style,
        ttlMs: p.ttlMs,
        phase: p.phase as any,
        flags: p.flags,
      },
      session.sessionId
    );

    if (!result.ok) {
      return this.ackReject(session, msg.opId, result.reason as any);
    }

    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    this.broadcastEvent({
      type: "EFFECT_CREATED",
      seq: this.nextSeq(),
      effect: result.effect,
    } as ServerEventEnvelope);

    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: UPDATE_EFFECT
  // -----------------------------------------------------------------------

  private intentUpdateEffect(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as {
      id?: string;
      anchor?: any;
      shape?: any;
      style?: any;
      ttlMs?: number;
      phase?: string;
      flags?: any;
    };

    if (!p.id || typeof p.id !== "string") {
      return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
    }

    const result = this.effects.update(p.id, {
      anchor: p.anchor,
      shape: p.shape,
      style: p.style,
      ttlMs: p.ttlMs,
      phase: p.phase as any,
      flags: p.flags,
    });

    if (!result.ok) {
      return this.ackReject(session, msg.opId, result.reason as any);
    }

    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    this.broadcastEvent({
      type: "EFFECT_UPDATED",
      seq: this.nextSeq(),
      effect: result.effect,
    } as ServerEventEnvelope);

    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: DELETE_EFFECT
  // -----------------------------------------------------------------------

  private intentDeleteEffect(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as { id?: string };

    if (!p.id || typeof p.id !== "string") {
      return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
    }

    if (!this.effects.delete(p.id)) {
      return this.ackReject(session, msg.opId, RejectReason.EFFECT_NOT_FOUND);
    }

    const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
    this.send(session.ws, ack);

    this.broadcastEvent({
      type: "EFFECT_DELETED",
      seq: this.nextSeq(),
      id: p.id,
      reason: "manual",
    } as ServerEventEnvelope);

    return ack;
  }

  // -----------------------------------------------------------------------
  // Effect TTL expiry callback
  // -----------------------------------------------------------------------

  private onEffectsExpired(expired: Effect[]): void {
    for (const effect of expired) {
      this.broadcastEvent({
        type: "EFFECT_DELETED",
        seq: this.nextSeq(),
        id: effect.id,
        reason: "expired",
      } as ServerEventEnvelope);
    }
  }

  // -----------------------------------------------------------------------
  // Shared reject helper
  // -----------------------------------------------------------------------

  private ackReject(session: Session, opId: string, reason: string): ServerEventEnvelope {
    const ack: ServerEventEnvelope = {
      type: "ACK",
      opId,
      accepted: false,
      reason: reason as any,
    };
    this.send(session.ws, ack);
    return ack;
  }

  // -----------------------------------------------------------------------
  // Intent: GENERATE_MAP — procedural generation from MapSpec
  // -----------------------------------------------------------------------

  private intentGenerateMap(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const p = msg.payload as Record<string, unknown>;

    if (!p.spec || typeof p.spec !== "object") {
      return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
    }

    const parsed = MapSpecSchema.safeParse(p.spec);
    if (!parsed.success) {
      return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
    }

    const spec = parsed.data;

    try {
      const result = generateMap(spec);

      // Load the generated terrain into game state
      // Pass chunked data directly if available (large maps skip base64 round-trip)
      this.game.loadFromSnapshot({
        meta: result.meta,
        tokens: [],
        blocked: [],
        obstacles: [],
        terrainB64: result.terrainB64,
        fogB64: result.fogB64,
        customTerrainColors: {},
        chunkMeta: result.chunkMeta,
        terrainChunks: result.terrainChunks,
        fogChunks: result.fogChunks,
      });
      this.effects.clear();

      const ack: ServerEventEnvelope = { type: "ACK", opId: msg.opId, accepted: true };
      this.send(session.ws, ack);

      // Broadcast the new snapshot to all connected clients
      for (const s of this.sessions.values()) {
        this.sendSnapshot(s);
      }

      return ack;
    } catch (err) {
      console.error("[mcp-map] GENERATE_MAP error:", (err as Error).message);
      return this.ackReject(session, msg.opId, RejectReason.INVALID_PAYLOAD);
    }
  }

  // -----------------------------------------------------------------------
  // Condition notice emission — called after successful token movement
  // -----------------------------------------------------------------------

  private emitConditionNotices(tokenId: string, to: Vec3): void {
    const token = this.game.tokens.get(tokenId);
    if (!token) return;

    // Look up terrain index at destination
    if (!this.game.inBounds(to)) return;
    const terrainIdx = this.game.terrain[this.game.idx(to.x, to.y, to.z)];
    if (terrainIdx === 0) return; // void terrain, no conditions

    // Resolve conditions from materials registry
    const conditions = this.materials.resolveConditions(terrainIdx);
    if (conditions.length === 0) return;

    // Emit a NOTICE event for each condition
    for (const cond of conditions) {
      const message = cond.messageTemplate
        .replace("{token}", token.name)
        .replace("{condition}", cond.label);

      // NOTICE is a valid ServerEventEnvelope member now
      this.broadcastEvent({
        type: "NOTICE",
        seq: this.nextSeq(),
        tokenId,
        tokenName: token.name,
        conditionId: cond.id,
        conditionLabel: cond.label,
        severity: cond.severity,
        message,
        at: to,
      } as ServerEventEnvelope);
    }
  }

  // -----------------------------------------------------------------------
  // Intent: REQUEST_PERF_STATS
  // -----------------------------------------------------------------------

  private intentPerfStats(session: Session, msg: C2S_Intent): ServerEventEnvelope {
    const stats = this.game.perfStats();

    // Compute snapshot size estimate
    const snap = this.game.snapshot();
    const snapJson = JSON.stringify(snap);
    const snapshotSizeBytes = new TextEncoder().encode(snapJson).byteLength;

    const ack: ServerEventEnvelope = {
      type: "ACK",
      opId: msg.opId,
      accepted: true,
      perfStats: {
        ...stats,
        snapshotSizeBytes,
        activeEffects: this.effects.count,
        sessionCount: this.sessions.size,
      },
    } as ServerEventEnvelope;
    this.send(session.ws, ack);
    return ack;
  }

  // -----------------------------------------------------------------------
  // Domain event broadcast (for v2 events beyond PATCH)
  // -----------------------------------------------------------------------

  private broadcastEvent(envelope: ServerEventEnvelope): void {
    for (const s of this.sessions.values()) {
      this.send(s.ws, envelope);
    }
  }

  private cacheOp(session: Session, opId: string, ack: ServerEventEnvelope): void {
    session.recentOpIds.set(opId, ack);
    // Evict oldest entries when window exceeded
    if (session.recentOpIds.size > this.config.idempotencyWindowSize) {
      const oldest = session.recentOpIds.keys().next().value!;
      session.recentOpIds.delete(oldest);
    }
  }

  // -----------------------------------------------------------------------
  // Test-only accessors
  // -----------------------------------------------------------------------

  get sessionCount(): number {
    return this.sessions.size;
  }

  get currentSeq(): number {
    return this.seq;
  }
}
