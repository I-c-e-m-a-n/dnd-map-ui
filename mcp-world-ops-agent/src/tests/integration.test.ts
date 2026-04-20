/**
 * Integration test: spins up the MCP server + agent, requests a move,
 * verifies the token ends at the target and steps happened.
 *
 * This test imports the MCP server module directly. If the import fails
 * (e.g. different build config), the entire suite is skipped.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { McpClient } from "../mcpClient.js";
import { StateMirror } from "../stateMirror.js";
import { JobQueue } from "../jobQueue.js";
import { HttpServer } from "../httpServer.js";
import { loadConfig, type AgentConfig } from "../config.js";
import http from "node:http";

// ---------------------------------------------------------------------------
// Conditional MCP server import
// ---------------------------------------------------------------------------

let MapServer: any = null;
let serverAvailable = false;

try {
  // Import server.ts directly — NOT index.ts which auto-starts a server
  const mod = await import("../../../mcp-map-server/src/server.js");
  MapServer = (mod as any).MapServer;
  serverAvailable = !!MapServer;
} catch {
  serverAvailable = false;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function httpPost(port: number, path: string, body: unknown): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request(
      { hostname: "127.0.0.1", port, path, method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf-8");
          try { resolve({ status: res.statusCode ?? 0, body: JSON.parse(text) }); }
          catch { resolve({ status: res.statusCode ?? 0, body: text }); }
        });
      }
    );
    req.on("error", reject);
    req.write(data);
    req.end();
  });
}

function httpGet(port: number, path: string): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${port}${path}`, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf-8");
        try { resolve({ status: res.statusCode ?? 0, body: JSON.parse(text) }); }
        catch { resolve({ status: res.statusCode ?? 0, body: text }); }
      });
    }).on("error", reject);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------------------------------------------------------------------------
// Integration test
// ---------------------------------------------------------------------------

const MCP_PORT = 19_200;
const AGENT_PORT = 19_201;

describe.skipIf(!serverAvailable)("integration: MCP server + agent", () => {
  let mcpServer: any = null;
  let mcpClient: McpClient | null = null;
  let mirror: StateMirror | null = null;
  let jobQueue: JobQueue | null = null;
  let httpServer: HttpServer | null = null;

  beforeAll(async () => {
    mcpServer = new MapServer({
      port: MCP_PORT,
      mapWidth: 20,
      mapHeight: 20,
      mapDepth: 3,
    });
    await mcpServer.start();

    const config: AgentConfig = {
      ...loadConfig(),
      mcpServerUrl: `ws://localhost:${MCP_PORT}`,
      httpPort: AGENT_PORT,
      maxConcurrentJobs: 4,
      intentTimeoutMs: 5_000,
      defaultMaxStepsPerSecond: 100,
    };

    mcpClient = new McpClient(config);
    mirror = new StateMirror();
    mcpClient.onEvent((event) => mirror!.applyEvent(event));
    jobQueue = new JobQueue(config);
    httpServer = new HttpServer(config, mcpClient, mirror, jobQueue);
    await httpServer.start();

    await mcpClient.connect();
    // Wait for STATE_SNAPSHOT
    await sleep(500);
  }, 15_000);

  afterAll(async () => {
    mcpClient?.close();
    try { await httpServer?.stop(); } catch { /* ignore */ }
    try { mcpServer?.stop(); } catch { /* ignore */ }
    await sleep(100);
  });

  it("spawns a token and moves it step-by-step to target", async () => {
    const spawnAck = await mcpClient!.sendIntent("SPAWN_TOKEN", {
      name: "IntegrationHero",
      color: "#ff0000",
      at: { x: 0, y: 0, z: 0 },
    });
    expect(spawnAck.accepted).toBe(true);
    await sleep(300);

    let tokenId: string | undefined;
    for (const t of mirror!.tokens.values()) {
      if (t.name === "IntegrationHero") { tokenId = t.id; break; }
    }
    expect(tokenId).toBeTruthy();

    const moveRes = await httpPost(AGENT_PORT, "/v1/move", {
      tokenId,
      to: { x: 5, y: 0, z: 0 },
      options: { maxStepsPerSecond: 100 },
    });
    expect(moveRes.status).toBe(202);
    const jobId = moveRes.body.jobId;

    let jobStatus = "queued";
    for (let i = 0; i < 60; i++) {
      await sleep(200);
      const jobRes = await httpGet(AGENT_PORT, `/v1/jobs/${jobId}`);
      jobStatus = jobRes.body.status;
      if (jobStatus === "completed" || jobStatus === "failed" || jobStatus === "cancelled") break;
    }

    expect(jobStatus).toBe("completed");
    expect(mirror!.getToken(tokenId!)?.pos).toEqual({ x: 5, y: 0, z: 0 });
  }, 15_000);

  it("GET /v1/state returns mirror state", async () => {
    const stateRes = await httpGet(AGENT_PORT, "/v1/state");
    expect(stateRes.status).toBe(200);
    expect(stateRes.body.meta).toBeDefined();
    expect(stateRes.body.tokens).toBeInstanceOf(Array);
  });

  it("GET /metrics returns prometheus-style text", async () => {
    const res = await httpGet(AGENT_PORT, "/metrics");
    expect(res.status).toBe(200);
    expect(typeof res.body).toBe("string");
    expect(res.body).toContain("intents_sent_total");
  });

  it("POST /v1/ping sends a ping", async () => {
    const res = await httpPost(AGENT_PORT, "/v1/ping", {
      at: { x: 3, y: 3, z: 0 },
      style: "info",
    });
    expect(res.status).toBe(202);
    await sleep(500);
    const jobRes = await httpGet(AGENT_PORT, `/v1/jobs/${res.body.jobId}`);
    expect(jobRes.body.status).toBe("completed");
  });

  it("POST /v1/cancel cancels a running move", async () => {
    const spawnAck = await mcpClient!.sendIntent("SPAWN_TOKEN", {
      name: "CancelTarget",
      color: "#00ff00",
      at: { x: 0, y: 5, z: 0 },
    });
    expect(spawnAck.accepted).toBe(true);
    await sleep(300);

    let tokenId: string | undefined;
    for (const t of mirror!.tokens.values()) {
      if (t.name === "CancelTarget") { tokenId = t.id; break; }
    }
    expect(tokenId).toBeTruthy();

    const moveRes = await httpPost(AGENT_PORT, "/v1/move", {
      tokenId,
      to: { x: 19, y: 5, z: 0 },
      options: { maxStepsPerSecond: 5 },
    });
    expect(moveRes.status).toBe(202);
    await sleep(600);

    const cancelRes = await httpPost(AGENT_PORT, "/v1/cancel", { jobId: moveRes.body.jobId });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.status).toBe("cancelled");
  }, 10_000);
});
