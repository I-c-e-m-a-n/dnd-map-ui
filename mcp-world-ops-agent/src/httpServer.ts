/**
 * HTTP control API for the World Ops Agent.
 *
 * Uses Node built-in http module (no Express dependency).
 * Routes:
 *   POST /v1/move
 *   POST /v1/cancel
 *   GET  /v1/jobs
 *   GET  /v1/jobs/:id
 *   POST /v1/terrain
 *   POST /v1/fog
 *   POST /v1/obstacles
 *   POST /v1/ping
 *   POST /v1/tokens
 *   POST /v1/blocks
 *   POST /v1/effects
 *   POST /v1/save
 *   POST /v1/load
 *   GET  /v1/state
 *   GET  /metrics
 */

import http from "node:http";
import type { AgentConfig } from "./config.js";
import type { McpClient } from "./mcpClient.js";
import type { StateMirror } from "./stateMirror.js";
import { JobQueue, type Job } from "./jobQueue.js";
import { executeMoveJob, DEFAULT_MOVE_OPTIONS, type MoveOptions } from "./jobs/moveStepwise.js";
import { executeTerrainJob, type TerrainRequest } from "./jobs/terrain.js";
import { executeFogJob, type FogRequest } from "./jobs/fog.js";
import { executeObstacleJob, type ObstacleRequest } from "./jobs/obstacles.js";
import { executePingJob, type PingRequest } from "./jobs/ping.js";
import { renderMetrics, m } from "./metrics.js";
import { log } from "./logger.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function text(res: http.ServerResponse, status: number, body: string, contentType = "text/plain"): void {
  res.writeHead(status, { "Content-Type": contentType });
  res.end(body);
}

// ---------------------------------------------------------------------------
// HttpServer
// ---------------------------------------------------------------------------

export class HttpServer {
  private server: http.Server;
  private config: AgentConfig;
  private mcpClient: McpClient;
  private mirror: StateMirror;
  private jobQueue: JobQueue;

  constructor(config: AgentConfig, mcpClient: McpClient, mirror: StateMirror, jobQueue: JobQueue) {
    this.config = config;
    this.mcpClient = mcpClient;
    this.mirror = mirror;
    this.jobQueue = jobQueue;
    this.server = http.createServer((req, res) => this.route(req, res));
  }

  async start(): Promise<void> {
    return new Promise((resolve) => {
      this.server.listen(this.config.httpPort, () => {
        log.info("http server listening", { port: this.config.httpPort });
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server.close((err) => (err ? reject(err) : resolve()));
    });
  }

  // -----------------------------------------------------------------------
  // Router
  // -----------------------------------------------------------------------

  private async route(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", `http://localhost:${this.config.httpPort}`);
    const method = req.method ?? "GET";
    const path = url.pathname;

    try {
      // POST routes
      if (method === "POST") {
        const body = await readBody(req);
        let parsed: unknown;
        try {
          parsed = JSON.parse(body);
        } catch {
          return json(res, 400, { error: "invalid JSON body" });
        }

        switch (path) {
          case "/v1/move":
            return this.handleMove(res, parsed as any);
          case "/v1/cancel":
            return this.handleCancel(res, parsed as any);
          case "/v1/terrain":
            return this.handleTerrain(res, parsed as any);
          case "/v1/fog":
            return this.handleFog(res, parsed as any);
          case "/v1/obstacles":
            return this.handleObstacles(res, parsed as any);
          case "/v1/ping":
            return this.handlePing(res, parsed as any);
          case "/v1/tokens":
            return this.handleTokens(res, parsed as any);
          case "/v1/blocks":
            return this.handleBlocks(res, parsed as any);
          case "/v1/effects":
            return this.handleEffects(res, parsed as any);
          case "/v1/save":
            return this.handleSave(res);
          case "/v1/load":
            return this.handleLoad(res, parsed as any);
          default:
            return json(res, 404, { error: "not found" });
        }
      }

      // GET routes
      if (method === "GET") {
        if (path === "/v1/jobs") {
          return json(res, 200, this.jobQueue.listJobs());
        }

        const jobMatch = path.match(/^\/v1\/jobs\/(.+)$/);
        if (jobMatch) {
          const job = this.jobQueue.getJob(jobMatch[1]);
          if (!job) return json(res, 404, { error: "job not found" });
          return json(res, 200, job);
        }

        if (path === "/v1/state") {
          const includeTerrain = url.searchParams.get("includeTerrain") === "true";
          return json(res, 200, this.mirror.redactedSnapshot(includeTerrain));
        }

        if (path === "/metrics" || path === "/v1/metrics") {
          return text(res, 200, renderMetrics(), "text/plain; charset=utf-8");
        }

        if (path === "/health") {
          return json(res, 200, { status: "ok", connected: this.mcpClient.connected });
        }

        return json(res, 404, { error: "not found" });
      }

      return json(res, 405, { error: "method not allowed" });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      log.error("http handler error", { path, error: message });
      return json(res, 500, { error: message });
    }
  }

  // -----------------------------------------------------------------------
  // POST /v1/move
  // -----------------------------------------------------------------------

  private handleMove(res: http.ServerResponse, body: any): void {
    const { tokenId, to, options } = body ?? {};

    if (!tokenId || typeof tokenId !== "string") {
      return json(res, 400, { error: "tokenId required" });
    }
    if (!to || typeof to.x !== "number" || typeof to.y !== "number") {
      return json(res, 400, { error: "to {x,y,z} required" });
    }
    const target = { x: to.x, y: to.y, z: to.z ?? 0 };

    // Check backpressure
    if (this.jobQueue.activeCount >= this.config.maxConcurrentJobs) {
      m.backpressureRejectionsTotal.inc();
      return json(res, 429, { error: "too many concurrent jobs" });
    }

    // Check per-token lock
    if (this.jobQueue.isTokenLocked(tokenId)) {
      return json(res, 409, { error: `token ${tokenId} already has an active move job` });
    }

    // Merge options with defaults
    const moveOpts: MoveOptions = {
      ...DEFAULT_MOVE_OPTIONS,
      maxTotalSteps: this.config.defaultMaxMoveSteps,
      timeoutMs: this.config.defaultJobTimeoutMs,
      maxStepsPerSecond: this.config.defaultMaxStepsPerSecond,
      ...(options ?? {}),
    };

    const mcpClient = this.mcpClient;
    const mirror = this.mirror;

    try {
      const job = this.jobQueue.enqueue(
        "MOVE_STEPWISE",
        (j, signal) => executeMoveJob(j, tokenId, target, moveOpts, mcpClient, mirror, signal),
        { tokenId, progress: { targetPos: target } }
      );

      return json(res, 202, { jobId: job.id, status: job.status });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return json(res, 409, { error: message });
    }
  }

  // -----------------------------------------------------------------------
  // POST /v1/cancel
  // -----------------------------------------------------------------------

  private handleCancel(res: http.ServerResponse, body: any): void {
    const { jobId } = body ?? {};
    if (!jobId || typeof jobId !== "string") {
      return json(res, 400, { error: "jobId required" });
    }

    const job = this.jobQueue.cancel(jobId);
    if (!job) {
      return json(res, 404, { error: "job not found" });
    }

    return json(res, 200, { jobId: job.id, status: job.status });
  }

  // -----------------------------------------------------------------------
  // POST /v1/terrain
  // -----------------------------------------------------------------------

  private handleTerrain(res: http.ServerResponse, body: any): void {
    const req = body as TerrainRequest;
    if (req.z === undefined || req.mode === undefined || req.terrainType === undefined) {
      return json(res, 400, { error: "z, mode, terrainType required" });
    }

    const mcpClient = this.mcpClient;
    const job = this.jobQueue.enqueue(
      "PAINT_TERRAIN",
      (signal: AbortSignal) => executeTerrainJob(req, mcpClient, signal)
    );

    return json(res, 202, { jobId: job.id, status: job.status });
  }

  // -----------------------------------------------------------------------
  // POST /v1/fog
  // -----------------------------------------------------------------------

  private handleFog(res: http.ServerResponse, body: any): void {
    const req = body as FogRequest;
    if (req.z === undefined || req.mode === undefined || req.visibility === undefined) {
      return json(res, 400, { error: "z, mode, visibility required" });
    }

    const mcpClient = this.mcpClient;
    const job = this.jobQueue.enqueue(
      "PAINT_FOG",
      (signal: AbortSignal) => executeFogJob(req, mcpClient, signal)
    );

    return json(res, 202, { jobId: job.id, status: job.status });
  }

  // -----------------------------------------------------------------------
  // POST /v1/obstacles
  // -----------------------------------------------------------------------

  private handleObstacles(res: http.ServerResponse, body: any): void {
    const req = body as ObstacleRequest;
    if (!req.action) {
      return json(res, 400, { error: "action required (create|update|delete)" });
    }

    // Validate obstacle size caps
    if (req.action === "create") {
      const { size } = req as any;
      if (size && (size.w > this.config.maxObstacleDimension || size.h > this.config.maxObstacleDimension || size.d > this.config.maxObstacleDimension)) {
        return json(res, 400, { error: `obstacle dimension exceeds max ${this.config.maxObstacleDimension}` });
      }
    }

    let kind: "CREATE_OBSTACLE" | "UPDATE_OBSTACLE" | "DELETE_OBSTACLE";
    switch (req.action) {
      case "create": kind = "CREATE_OBSTACLE"; break;
      case "update": kind = "UPDATE_OBSTACLE"; break;
      case "delete": kind = "DELETE_OBSTACLE"; break;
      default: return json(res, 400, { error: "invalid action" });
    }

    const mcpClient = this.mcpClient;
    const job = this.jobQueue.enqueue(
      kind,
      (signal: AbortSignal) => executeObstacleJob(req, mcpClient, signal)
    );

    return json(res, 202, { jobId: job.id, status: job.status });
  }

  // -----------------------------------------------------------------------
  // POST /v1/ping
  // -----------------------------------------------------------------------

  private handlePing(res: http.ServerResponse, body: any): void {
    const req = body as PingRequest;
    if (!req.at || typeof req.at.x !== "number" || typeof req.at.y !== "number") {
      return json(res, 400, { error: "at {x,y,z} required" });
    }
    req.at.z = req.at.z ?? 0;

    const mcpClient = this.mcpClient;
    const job = this.jobQueue.enqueue(
      "PING",
      (signal: AbortSignal) => executePingJob(req, mcpClient, signal)
    );

    return json(res, 202, { jobId: job.id, status: job.status });
  }

  // -----------------------------------------------------------------------
  // POST /v1/tokens — spawn, delete, update tokens
  // -----------------------------------------------------------------------

  private async handleTokens(res: http.ServerResponse, body: any): Promise<void> {
    const { action } = body ?? {};
    if (!action) return json(res, 400, { error: "action required (spawn|delete|update)" });

    try {
      switch (action) {
        case "spawn": {
          const { name, color, at, shape } = body;
          if (!at || typeof at.x !== "number" || typeof at.y !== "number") {
            return json(res, 400, { error: "at {x,y,z} required" });
          }
          const ack = await this.mcpClient.sendIntent("SPAWN_TOKEN", {
            name: name ?? "Token",
            color: color ?? "#e74c3c",
            at: { x: at.x, y: at.y, z: at.z ?? 0 },
            shape: shape ?? "cylinder",
          });
          return json(res, ack.accepted ? 200 : 400, ack);
        }
        case "delete": {
          const { id } = body;
          if (!id) return json(res, 400, { error: "id required" });
          const ack = await this.mcpClient.sendIntent("DELETE_TOKEN", { id });
          return json(res, ack.accepted ? 200 : 400, ack);
        }
        case "update": {
          const { id, name, color, shape } = body;
          if (!id) return json(res, 400, { error: "id required" });
          const payload: Record<string, unknown> = { id };
          if (name !== undefined) payload.name = name;
          if (color !== undefined) payload.color = color;
          if (shape !== undefined) payload.shape = shape;
          const ack = await this.mcpClient.sendIntent("UPDATE_TOKEN", payload);
          return json(res, ack.accepted ? 200 : 400, ack);
        }
        default:
          return json(res, 400, { error: "invalid action (spawn|delete|update)" });
      }
    } catch (err) {
      return json(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  }

  // -----------------------------------------------------------------------
  // POST /v1/blocks — create or clear blocks
  // -----------------------------------------------------------------------

  private async handleBlocks(res: http.ServerResponse, body: any): Promise<void> {
    const { action, x, y, z } = body ?? {};
    if (!action) return json(res, 400, { error: "action required (create|clear)" });
    if (typeof x !== "number" || typeof y !== "number") {
      return json(res, 400, { error: "x, y required" });
    }

    try {
      const intentType = action === "create" ? "CREATE_BLOCK" : "CLEAR_BLOCK";
      const ack = await this.mcpClient.sendIntent(intentType, { x, y, z: z ?? 0 });
      return json(res, ack.accepted ? 200 : 400, ack);
    } catch (err) {
      return json(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  }

  // -----------------------------------------------------------------------
  // POST /v1/effects — create, update, delete effects
  // -----------------------------------------------------------------------

  private async handleEffects(res: http.ServerResponse, body: any): Promise<void> {
    const { action } = body ?? {};
    if (!action) return json(res, 400, { error: "action required (create|update|delete)" });

    try {
      switch (action) {
        case "create": {
          const { kind, anchor, shape, style, ttlMs } = body;
          const ack = await this.mcpClient.sendIntent("CREATE_EFFECT", { kind, anchor, shape, style, ttlMs });
          return json(res, ack.accepted ? 200 : 400, ack);
        }
        case "update": {
          const { id, ...rest } = body;
          if (!id) return json(res, 400, { error: "id required" });
          const ack = await this.mcpClient.sendIntent("UPDATE_EFFECT", { id, ...rest });
          return json(res, ack.accepted ? 200 : 400, ack);
        }
        case "delete": {
          const { id } = body;
          if (!id) return json(res, 400, { error: "id required" });
          const ack = await this.mcpClient.sendIntent("DELETE_EFFECT", { id });
          return json(res, ack.accepted ? 200 : 400, ack);
        }
        default:
          return json(res, 400, { error: "invalid action (create|update|delete)" });
      }
    } catch (err) {
      return json(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  }

  // -----------------------------------------------------------------------
  // POST /v1/save — returns current state snapshot as JSON
  // -----------------------------------------------------------------------

  private handleSave(res: http.ServerResponse): void {
    const snapshot = this.mirror.redactedSnapshot(true);
    return json(res, 200, { snapshot, savedAt: new Date().toISOString() });
  }

  // -----------------------------------------------------------------------
  // POST /v1/load — load a saved snapshot into the server
  // -----------------------------------------------------------------------

  private async handleLoad(res: http.ServerResponse, body: any): Promise<void> {
    const { snapshot } = body ?? {};
    if (!snapshot) return json(res, 400, { error: "snapshot object required" });

    try {
      const ack = await this.mcpClient.sendIntent("LOAD_MAP", { snapshot });
      return json(res, ack.accepted ? 200 : 400, ack);
    } catch (err) {
      return json(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  }
}
