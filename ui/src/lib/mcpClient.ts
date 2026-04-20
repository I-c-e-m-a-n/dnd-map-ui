/**
 * MCP Map Client — UI-side WebSocket client
 * ==========================================
 *
 * Lifecycle:
 *   1. connect(url) → opens WS, sends HELLO on open
 *   2. Server responds WELCOME (seq 0) → state = "connected"
 *   3. Server sends STATE_SNAPSHOT (seq 1+) → onSnapshot callback
 *   4. sendIntent(intentType, payload) → Promise<S2C_Ack>
 *   5. Server sends PATCH / ACK / ERROR → routed to callbacks or pending ops
 *   6. close() → clean teardown, rejects all pending ops
 *
 * Reconnect: exponential backoff (1s → 2s → 4s → ... capped at 30s).
 * On reconnect, sends HELLO again (new session), then RESYNC_REQUEST
 * with lastSeqSeen if we had a previous session.
 *
 * Seq tracking: if incoming seq > lastSeqSeen + 1 (after initial snapshot),
 * sends RESYNC_REQUEST. On STATE_SNAPSHOT, resets seq baseline.
 *
 * Backpressure: rejects sendIntent if pending ops exceed MAX_IN_FLIGHT.
 * Pending op timeout: rejects after OP_TIMEOUT_MS.
 */

import {
  PROTOCOL_VERSION,
  encode,
  type ClientIntentEnvelope,
  type ServerEventEnvelope,
  type S2C_Ack,
  type S2C_Welcome,
  type S2C_StateSnapshot,
  type S2C_Patch,
  type S2C_Error,
  type PatchOp,
} from "@dnd-map/shared";
import type { Scene } from "@dnd-map/shared";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export interface McpClientConfig {
  /** Unique client identifier sent in HELLO. */
  clientId: string;
  /** Max concurrent in-flight intents before backpressure rejects. */
  maxInFlight: number;
  /** Timeout (ms) for a pending intent before auto-reject. */
  opTimeoutMs: number;
  /** Initial reconnect delay (ms). */
  reconnectBaseMs: number;
  /** Max reconnect delay (ms). */
  reconnectMaxMs: number;
  /** Heartbeat interval (ms). 0 = disabled. */
  heartbeatMs: number;
}

const DEFAULT_CONFIG: McpClientConfig = {
  clientId: `ui-${Math.random().toString(36).slice(2, 10)}`,
  maxInFlight: 32,
  opTimeoutMs: 10_000,
  reconnectBaseMs: 1_000,
  reconnectMaxMs: 30_000,
  heartbeatMs: 15_000,
};

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export type McpConnectionState =
  | "disconnected"
  | "connecting"
  | "hello_sent"
  | "connected"
  | "reconnecting";

/** 3D game state attached to STATE_SNAPSHOT by server. */
export interface GameStateSnapshot {
  meta: { w: number; h: number; d: number };
  tokens: Array<{ id: string; name: string; color: string; fly: boolean; pos: { x: number; y: number; z: number } }>;
  blocked: string[];
  obstacles?: Array<{ id: string; pos: { x: number; y: number; z: number }; size: { w: number; h: number; d: number }; kind: string }>;
  terrainB64?: string;
  fogB64?: string;
}

export interface McpClientEvent {
  type:
    | "state_change"
    | "snapshot"
    | "patch"
    | "ack"
    | "error"
    | "pong"
    | "resync_requested"
    | "terrain_patch"
    | "fog_patch"
    | "obstacle_created"
    | "obstacle_updated"
    | "obstacle_deleted"
    | "map_resized"
    | "token_moved"
    | "pinged"
    | "effect_created"
    | "effect_updated"
    | "effect_deleted"
    | "notice";
  connectionState?: McpConnectionState;
  snapshot?: Scene;
  gameState?: GameStateSnapshot;
  patch?: PatchOp[];
  seq?: number;
  ack?: S2C_Ack;
  error?: S2C_Error;
  pongTs?: number;
  // v2 domain event payloads
  terrainPatch?: { z: number; updates: Array<{ x: number; y: number; terrainType: number }> };
  fogPatch?: { z: number; updates: Array<{ x: number; y: number; visible: boolean }> };
  obstacle?: { id: string; pos: { x: number; y: number; z: number }; size: { w: number; h: number; d: number }; kind: string };
  obstacleId?: string;
  mapMeta?: { w: number; h: number; d: number };
  tokenMoved?: { id: string; to: { x: number; y: number; z: number }; cause: string; jumped: boolean };
  ping?: { at: { x: number; y: number; z: number }; style: "default" | "danger" | "info"; by?: string };
  effect?: any;
  effectId?: string;
  effectDeleteReason?: "manual" | "expired";
  notice?: {
    tokenId: string;
    tokenName: string;
    conditionId: string;
    conditionLabel: string;
    severity: "info" | "warning" | "danger";
    message: string;
    at: { x: number; y: number; z: number };
  };
}

export type McpEventListener = (event: McpClientEvent) => void;

interface PendingOp {
  opId: string;
  resolve: (ack: S2C_Ack) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface IntentHandle {
  opId: string;
  promise: Promise<S2C_Ack>;
}

// ---------------------------------------------------------------------------
// McpClient
// ---------------------------------------------------------------------------

export class McpClient {
  readonly config: McpClientConfig;

  private url = "";
  private ws: WebSocket | null = null;
  private state: McpConnectionState = "disconnected";
  private sessionId: string | null = null;
  private lastSeqSeen = -1;
  private seqInitialized = false;
  private opCounter = 0;

  private pending = new Map<string, PendingOp>();
  private listeners = new Set<McpEventListener>();

  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private intentionalClose = false;

  constructor(config?: Partial<McpClientConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  // -----------------------------------------------------------------------
  // Public API
  // -----------------------------------------------------------------------

  get connectionState(): McpConnectionState {
    return this.state;
  }

  get pendingCount(): number {
    return this.pending.size;
  }

  get currentSeq(): number {
    return this.lastSeqSeen;
  }

  subscribe(listener: McpEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  connect(url: string): void {
    this.url = url;
    this.intentionalClose = false;
    this.doConnect();
  }

  sendIntent(
    intentType: string,
    payload: Record<string, unknown>
  ): IntentHandle {
    if (this.state !== "connected") {
      return {
        opId: "",
        promise: Promise.reject(new Error("Not connected")),
      };
    }

    if (this.pending.size >= this.config.maxInFlight) {
      return {
        opId: "",
        promise: Promise.reject(
          new Error(`Backpressure: ${this.pending.size} ops in flight (max ${this.config.maxInFlight})`)
        ),
      };
    }

    const opId = this.nextOpId();

    const promise = new Promise<S2C_Ack>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(opId);
        reject(new Error(`Op ${opId} timed out after ${this.config.opTimeoutMs}ms`));
      }, this.config.opTimeoutMs);

      this.pending.set(opId, { opId, resolve, reject, timer });

      const envelope: ClientIntentEnvelope = {
        type: "INTENT",
        opId,
        intentType,
        payload,
      };
      this.wsSend(envelope);
    });

    return { opId, promise };
  }

  close(): void {
    this.intentionalClose = true;
    this.clearReconnectTimer();
    this.clearHeartbeat();
    this.rejectAllPending("Client closed");
    if (this.ws) {
      this.ws.close(1000, "client close");
      this.ws = null;
    }
    this.setState("disconnected");
  }

  // -----------------------------------------------------------------------
  // Connection lifecycle
  // -----------------------------------------------------------------------

  private doConnect(): void {
    this.clearReconnectTimer();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }

    this.setState("connecting");

    const ws = new WebSocket(this.url);
    this.ws = ws;

    ws.onopen = () => {
      this.setState("hello_sent");
      this.wsSend({
        type: "HELLO",
        clientId: this.config.clientId,
        protocolVersion: PROTOCOL_VERSION,
      });
    };

    ws.onmessage = (ev: MessageEvent) => {
      this.onRawMessage(ev.data as string);
    };

    ws.onerror = () => {
      // onerror is always followed by onclose; handle reconnect there.
    };

    ws.onclose = () => {
      this.ws = null;
      this.clearHeartbeat();
      if (!this.intentionalClose) {
        this.setState("reconnecting");
        this.scheduleReconnect();
      } else {
        this.setState("disconnected");
      }
    };
  }

  private scheduleReconnect(): void {
    const delay = Math.min(
      this.config.reconnectBaseMs * Math.pow(2, this.reconnectAttempt),
      this.config.reconnectMaxMs
    );
    this.reconnectAttempt++;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.doConnect();
    }, delay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  // -----------------------------------------------------------------------
  // Heartbeat
  // -----------------------------------------------------------------------

  private startHeartbeat(): void {
    this.clearHeartbeat();
    if (this.config.heartbeatMs <= 0) return;
    this.heartbeatTimer = setInterval(() => {
      this.wsSend({ type: "PING", ts: Date.now() });
    }, this.config.heartbeatMs);
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  // -----------------------------------------------------------------------
  // Message handling
  // -----------------------------------------------------------------------

  private onRawMessage(raw: string): void {
    let msg: ServerEventEnvelope;
    try {
      msg = JSON.parse(raw) as ServerEventEnvelope;
    } catch {
      return;
    }

    switch (msg.type) {
      case "WELCOME":
        this.onWelcome(msg as S2C_Welcome);
        break;
      case "STATE_SNAPSHOT":
        this.onStateSnapshot(msg as S2C_StateSnapshot);
        break;
      case "PATCH":
        this.onPatch(msg as S2C_Patch);
        break;
      case "ACK":
        this.onAck(msg as S2C_Ack);
        break;
      case "ERROR":
        this.onError(msg as S2C_Error);
        break;
      case "PONG":
        this.emit({ type: "pong", pongTs: msg.ts });
        break;
      case "TERRAIN_PATCH":
        this.onDomainEvent(msg);
        this.emit({
          type: "terrain_patch",
          seq: (msg as any).seq,
          terrainPatch: { z: (msg as any).z, updates: (msg as any).updates },
        });
        break;
      case "FOG_PATCH":
        this.onDomainEvent(msg);
        this.emit({
          type: "fog_patch",
          seq: (msg as any).seq,
          fogPatch: { z: (msg as any).z, updates: (msg as any).updates },
        });
        break;
      case "OBSTACLE_CREATED":
        this.onDomainEvent(msg);
        this.emit({
          type: "obstacle_created",
          seq: (msg as any).seq,
          obstacle: (msg as any).obstacle,
        });
        break;
      case "OBSTACLE_UPDATED":
        this.onDomainEvent(msg);
        this.emit({
          type: "obstacle_updated",
          seq: (msg as any).seq,
          obstacle: (msg as any).obstacle,
        });
        break;
      case "OBSTACLE_DELETED":
        this.onDomainEvent(msg);
        this.emit({
          type: "obstacle_deleted",
          seq: (msg as any).seq,
          obstacleId: (msg as any).id,
        });
        break;
      case "MAP_RESIZED":
        this.onDomainEvent(msg);
        this.emit({
          type: "map_resized",
          seq: (msg as any).seq,
          mapMeta: (msg as any).meta,
        });
        break;
      case "TOKEN_MOVED":
        this.onDomainEvent(msg);
        this.emit({
          type: "token_moved",
          seq: (msg as any).seq,
          tokenMoved: {
            id: (msg as any).id,
            to: (msg as any).to,
            cause: (msg as any).cause,
            jumped: (msg as any).jumped,
          },
        });
        break;
      case "PINGED":
        this.onDomainEvent(msg);
        this.emit({
          type: "pinged",
          seq: (msg as any).seq,
          ping: {
            at: (msg as any).at,
            style: (msg as any).style,
            by: (msg as any).by,
          },
        });
        break;
      case "EFFECT_CREATED":
        this.onDomainEvent(msg);
        this.emit({
          type: "effect_created",
          seq: (msg as any).seq,
          effect: (msg as any).effect,
        });
        break;
      case "EFFECT_UPDATED":
        this.onDomainEvent(msg);
        this.emit({
          type: "effect_updated",
          seq: (msg as any).seq,
          effect: (msg as any).effect,
        });
        break;
      case "EFFECT_DELETED":
        this.onDomainEvent(msg);
        this.emit({
          type: "effect_deleted",
          seq: (msg as any).seq,
          effectId: (msg as any).id,
          effectDeleteReason: (msg as any).reason,
        });
        break;
      case "NOTICE":
        this.onDomainEvent(msg);
        this.emit({
          type: "notice",
          seq: (msg as any).seq,
          notice: {
            tokenId: (msg as any).tokenId,
            tokenName: (msg as any).tokenName,
            conditionId: (msg as any).conditionId,
            conditionLabel: (msg as any).conditionLabel,
            severity: (msg as any).severity,
            message: (msg as any).message,
            at: (msg as any).at,
          },
        });
        break;
    }
  }

  /**
   * Track seq for domain events that carry a seq field.
   * Triggers resync if a gap is detected.
   */
  private onDomainEvent(msg: ServerEventEnvelope): void {
    const seq = (msg as any).seq as number | undefined;
    if (typeof seq !== "number") return;

    if (this.seqInitialized && seq > this.lastSeqSeen + 1) {
      this.wsSend({
        type: "RESYNC_REQUEST",
        lastSeqSeen: this.lastSeqSeen,
      });
      this.emit({ type: "resync_requested", seq: this.lastSeqSeen });
      return;
    }

    this.lastSeqSeen = seq;
  }

  private onWelcome(msg: S2C_Welcome): void {
    this.sessionId = msg.sessionId;
    this.reconnectAttempt = 0;
    this.setState("connected");
    this.startHeartbeat();

    // If we had a previous session with seq data, request resync
    if (this.lastSeqSeen > 0) {
      this.wsSend({
        type: "RESYNC_REQUEST",
        lastSeqSeen: this.lastSeqSeen,
      });
      this.emit({ type: "resync_requested", seq: this.lastSeqSeen });
    }
  }

  private onStateSnapshot(msg: S2C_StateSnapshot): void {
    // STATE_SNAPSHOT resets our seq baseline
    this.lastSeqSeen = msg.seq;
    this.seqInitialized = true;
    // Server attaches full 3D gameState as an extra field (not in Zod schema)
    const gameState = (msg as Record<string, unknown>).gameState as GameStateSnapshot | undefined;
    this.emit({ type: "snapshot", snapshot: msg.state, gameState, seq: msg.seq });
  }

  private onPatch(msg: S2C_Patch): void {
    if (this.seqInitialized && msg.seq > this.lastSeqSeen + 1) {
      // Seq gap detected — request resync
      this.wsSend({
        type: "RESYNC_REQUEST",
        lastSeqSeen: this.lastSeqSeen,
      });
      this.emit({ type: "resync_requested", seq: this.lastSeqSeen });
      return;
    }

    this.lastSeqSeen = msg.seq;
    this.emit({ type: "patch", patch: msg.patch, seq: msg.seq });
  }

  private onAck(msg: S2C_Ack): void {
    const op = this.pending.get(msg.opId);
    if (op) {
      clearTimeout(op.timer);
      this.pending.delete(msg.opId);
      op.resolve(msg);
    }
    this.emit({ type: "ack", ack: msg });
  }

  private onError(msg: S2C_Error): void {
    if (msg.opId) {
      const op = this.pending.get(msg.opId);
      if (op) {
        clearTimeout(op.timer);
        this.pending.delete(msg.opId);
        op.reject(new Error(`Server error [${msg.code}]: ${msg.message}`));
      }
    }
    this.emit({ type: "error", error: msg });
  }

  // -----------------------------------------------------------------------
  // State & emit
  // -----------------------------------------------------------------------

  private setState(s: McpConnectionState): void {
    if (this.state === s) return;
    this.state = s;
    this.emit({ type: "state_change", connectionState: s });
  }

  private emit(event: McpClientEvent): void {
    for (const fn of this.listeners) {
      try {
        fn(event);
      } catch {
        // Listener errors must not break the client
      }
    }
  }

  // -----------------------------------------------------------------------
  // Transport helpers
  // -----------------------------------------------------------------------

  private wsSend(envelope: ClientIntentEnvelope): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(encode(envelope));
    }
  }

  private nextOpId(): string {
    return `${this.config.clientId}-${++this.opCounter}-${Date.now().toString(36)}`;
  }

  private rejectAllPending(reason: string): void {
    for (const op of this.pending.values()) {
      clearTimeout(op.timer);
      op.reject(new Error(reason));
    }
    this.pending.clear();
  }
}
