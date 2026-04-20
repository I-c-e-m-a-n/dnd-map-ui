/**
 * MCP Client Wrapper for the World Ops Agent.
 *
 * Responsibilities:
 * - WebSocket connect/reconnect with exponential backoff
 * - HELLO/WELCOME handshake
 * - Snapshot + patch stream handling (delegates to StateMirror)
 * - Seq tracking; RESYNC_REQUEST on gaps
 * - Heartbeat PING/PONG
 * - Pending op tracking with timeout
 * - Backpressure: max in-flight intents
 */

import WebSocket from "ws";
import { nanoid } from "nanoid";
import {
  PROTOCOL_VERSION,
  encode,
  type ServerEventEnvelope,
  type S2C_Ack,
  type S2C_Welcome,
} from "@dnd-map/shared";
import type { AgentConfig } from "./config.js";
import { log } from "./logger.js";
import { m } from "./metrics.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type McpEventHandler = (event: ServerEventEnvelope) => void;

export interface PendingOp {
  opId: string;
  intentType: string;
  sentAt: number;
  resolve: (ack: S2C_Ack) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

// ---------------------------------------------------------------------------
// McpClient
// ---------------------------------------------------------------------------

export class McpClient {
  private ws: WebSocket | null = null;
  private config: AgentConfig;
  private sessionId: string | null = null;
  private lastSeqSeen = 0;
  private pendingOps: Map<string, PendingOp> = new Map();
  private eventHandlers: McpEventHandler[] = [];
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private intentionalClose = false;
  private _connected = false;
  private welcomeResolve: ((welcome: S2C_Welcome) => void) | null = null;
  private welcomeReject: ((err: Error) => void) | null = null;

  constructor(config: AgentConfig) {
    this.config = config;
  }

  get connected(): boolean {
    return this._connected;
  }

  get inflightCount(): number {
    return this.pendingOps.size;
  }

  // -----------------------------------------------------------------------
  // Event subscription
  // -----------------------------------------------------------------------

  onEvent(handler: McpEventHandler): () => void {
    this.eventHandlers.push(handler);
    return () => {
      this.eventHandlers = this.eventHandlers.filter((h) => h !== handler);
    };
  }

  private emit(event: ServerEventEnvelope): void {
    for (const h of this.eventHandlers) {
      try {
        h(event);
      } catch (err) {
        log.error("event handler threw", { error: String(err) });
      }
    }
  }

  // -----------------------------------------------------------------------
  // Connect
  // -----------------------------------------------------------------------

  async connect(): Promise<S2C_Welcome> {
    this.intentionalClose = false;
    return new Promise<S2C_Welcome>((resolve, reject) => {
      this.welcomeResolve = resolve;
      this.welcomeReject = reject;
      this.doConnect();
    });
  }

  private doConnect(): void {
    log.info("mcp_client connecting", { url: this.config.mcpServerUrl, attempt: this.reconnectAttempt });

    try {
      this.ws = new WebSocket(this.config.mcpServerUrl);
    } catch (err) {
      log.error("ws constructor failed", { error: String(err) });
      this.scheduleReconnect();
      return;
    }

    this.ws.on("open", () => {
      log.info("ws open, sending HELLO");
      this.send({
        type: "HELLO",
        clientId: this.config.clientId,
        protocolVersion: PROTOCOL_VERSION,
      });
    });

    this.ws.on("message", (data) => {
      this.onRawMessage(data);
    });

    this.ws.on("close", (code, reason) => {
      log.warn("ws closed", { code, reason: reason.toString() });
      this.handleDisconnect();
    });

    this.ws.on("error", (err) => {
      log.error("ws error", { error: err.message });
    });
  }

  // -----------------------------------------------------------------------
  // Disconnect / Reconnect
  // -----------------------------------------------------------------------

  close(): void {
    this.intentionalClose = true;
    this.cleanup();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  private handleDisconnect(): void {
    this._connected = false;
    m.agentConnected.set(0);
    this.cleanup();

    if (this.intentionalClose) return;

    // Reject all pending ops
    for (const op of this.pendingOps.values()) {
      clearTimeout(op.timer);
      op.reject(new Error("disconnected"));
    }
    this.pendingOps.clear();

    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.intentionalClose) return;
    this.reconnectAttempt++;
    const delay = Math.min(
      this.config.reconnectBaseMs * Math.pow(2, this.reconnectAttempt - 1),
      this.config.reconnectMaxMs
    );
    log.info("scheduling reconnect", { attempt: this.reconnectAttempt, delayMs: delay });
    m.mcpReconnectCount.inc();
    this.reconnectTimer = setTimeout(() => {
      this.doConnect();
    }, delay);
  }

  private cleanup(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.pongTimer) {
      clearTimeout(this.pongTimer);
      this.pongTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  // -----------------------------------------------------------------------
  // Message handling
  // -----------------------------------------------------------------------

  private onRawMessage(data: WebSocket.RawData): void {
    let msg: ServerEventEnvelope;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      log.warn("unparseable message from MCP server");
      return;
    }

    // Route by type
    switch (msg.type) {
      case "WELCOME":
        this.onWelcome(msg);
        break;
      case "STATE_SNAPSHOT":
        this.onSeqMessage(msg);
        this.emit(msg);
        break;
      case "PATCH":
      case "TERRAIN_PATCH":
      case "FOG_PATCH":
      case "OBSTACLE_CREATED":
      case "OBSTACLE_UPDATED":
      case "OBSTACLE_DELETED":
      case "MAP_RESIZED":
      case "TOKEN_MOVED":
      case "PINGED":
        this.onSeqMessage(msg);
        this.emit(msg);
        break;
      case "ACK":
        this.onAck(msg);
        break;
      case "ERROR":
        log.error("server error", { code: msg.code, message: msg.message, opId: msg.opId });
        if (msg.opId) {
          const pending = this.pendingOps.get(msg.opId);
          if (pending) {
            clearTimeout(pending.timer);
            this.pendingOps.delete(msg.opId);
            pending.reject(new Error(`MCP ERROR: ${msg.code} — ${msg.message}`));
          }
        }
        break;
      case "PONG":
        this.onPong();
        break;
      default:
        log.debug("unhandled message type", { type: (msg as any).type });
    }
  }

  private onWelcome(msg: S2C_Welcome): void {
    this.sessionId = msg.sessionId;
    this._connected = true;
    this.reconnectAttempt = 0;
    this.lastSeqSeen = 0;
    m.agentConnected.set(1);
    log.info("welcome received", { sessionId: msg.sessionId, protocolVersion: msg.protocolVersion });
    this.startHeartbeat();

    if (this.welcomeResolve) {
      this.welcomeResolve(msg);
      this.welcomeResolve = null;
      this.welcomeReject = null;
    }
  }

  private onSeqMessage(msg: ServerEventEnvelope & { seq: number }): void {
    const seq = (msg as any).seq as number;
    if (typeof seq !== "number") return;

    if (seq > this.lastSeqSeen + 1 && this.lastSeqSeen > 0) {
      log.warn("seq gap detected", { expected: this.lastSeqSeen + 1, got: seq });
      this.requestResync();
    }

    if (seq > this.lastSeqSeen) {
      this.lastSeqSeen = seq;
    }
  }

  private onAck(msg: S2C_Ack): void {
    const pending = this.pendingOps.get(msg.opId);
    if (!pending) {
      log.debug("ack for unknown opId", { opId: msg.opId });
      return;
    }

    clearTimeout(pending.timer);
    this.pendingOps.delete(msg.opId);

    const latency = Date.now() - pending.sentAt;
    m.acksTotal.inc({
      accepted: String(msg.accepted),
      reason: msg.reason ?? "",
      type: pending.intentType,
    });
    m.ackLatencyMs.observe({ type: pending.intentType }, latency);

    log.debug("ack received", {
      opId: msg.opId,
      intentType: pending.intentType,
      accepted: msg.accepted,
      reason: msg.reason,
      latencyMs: latency,
    });

    pending.resolve(msg);
  }

  // -----------------------------------------------------------------------
  // Heartbeat
  // -----------------------------------------------------------------------

  private startHeartbeat(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(() => {
      this.sendPing();
    }, this.config.heartbeatIntervalMs);
  }

  private sendPing(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.send({ type: "PING", ts: Date.now() });
    if (this.pongTimer) clearTimeout(this.pongTimer);
    this.pongTimer = setTimeout(() => {
      log.warn("pong timeout, forcing reconnect");
      if (this.ws) this.ws.close();
    }, this.config.heartbeatTimeoutMs);
  }

  private onPong(): void {
    if (this.pongTimer) {
      clearTimeout(this.pongTimer);
      this.pongTimer = null;
    }
  }

  // -----------------------------------------------------------------------
  // Resync
  // -----------------------------------------------------------------------

  requestResync(): void {
    log.info("requesting resync", { lastSeqSeen: this.lastSeqSeen });
    m.mcpResyncCount.inc();
    this.send({ type: "RESYNC_REQUEST", lastSeqSeen: this.lastSeqSeen });
    // Reset seq to 0 so the next STATE_SNAPSHOT resets it
    this.lastSeqSeen = 0;
  }

  // -----------------------------------------------------------------------
  // Send intent
  // -----------------------------------------------------------------------

  async sendIntent(intentType: string, payload: Record<string, unknown>): Promise<S2C_Ack> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error("not connected");
    }

    if (this.pendingOps.size >= this.config.maxInflightIntents) {
      m.backpressureRejectionsTotal.inc();
      throw new Error("backpressure: too many in-flight intents");
    }

    const opId = nanoid(16);
    const sentAt = Date.now();

    m.intentsSentTotal.inc({ type: intentType });

    return new Promise<S2C_Ack>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingOps.delete(opId);
        reject(new Error(`intent timeout: ${intentType} opId=${opId}`));
      }, this.config.intentTimeoutMs);

      this.pendingOps.set(opId, { opId, intentType, sentAt, resolve, reject, timer });

      this.send({
        type: "INTENT",
        opId,
        intentType,
        payload,
      });

      log.debug("intent sent", { opId, intentType });
    });
  }

  // -----------------------------------------------------------------------
  // Low-level send
  // -----------------------------------------------------------------------

  private send(msg: Record<string, unknown>): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(msg));
  }
}
