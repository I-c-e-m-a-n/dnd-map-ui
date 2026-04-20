/**
 * Smoke script for the World Ops Agent.
 *
 * Assumes:
 * - MCP server is running on ws://localhost:9090
 * - Agent is running on http://localhost:9100
 *
 * Usage: npx tsx scripts/smoke_agent.ts [agentUrl]
 */

import http from "node:http";
import WebSocket from "ws";
import { PROTOCOL_VERSION } from "@dnd-map/shared";

const AGENT_URL = process.argv[2] ?? "http://localhost:9100";
const MCP_URL = process.env.MCP_SERVER_URL ?? "ws://localhost:9090";

let passed = 0;
let failed = 0;

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

function post(path: string, body: unknown): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const url = new URL(path, AGENT_URL);
    const data = JSON.stringify(body);
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf-8");
          try {
            resolve({ status: res.statusCode ?? 0, body: JSON.parse(text) });
          } catch {
            resolve({ status: res.statusCode ?? 0, body: text });
          }
        });
      }
    );
    req.on("error", reject);
    req.write(data);
    req.end();
  });
}

function get(path: string): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const url = new URL(path, AGENT_URL);
    http.get(url.toString(), (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf-8");
        try {
          resolve({ status: res.statusCode ?? 0, body: JSON.parse(text) });
        } catch {
          resolve({ status: res.statusCode ?? 0, body: text });
        }
      });
    }).on("error", reject);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function check(label: string, ok: boolean, detail?: string): void {
  if (ok) {
    console.log(`  PASS: ${label}`);
    passed++;
  } else {
    console.error(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`);
    failed++;
  }
}

// ---------------------------------------------------------------------------
// Spawn a token via MCP directly (agent has no spawn endpoint)
// ---------------------------------------------------------------------------

async function spawnToken(name: string, x: number, y: number, z: number): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(MCP_URL);
    let tokenId: string | null = null;

    ws.on("open", () => {
      ws.send(JSON.stringify({ type: "HELLO", clientId: "smoke-spawner", protocolVersion: PROTOCOL_VERSION }));
    });

    ws.on("message", (data) => {
      const msg = JSON.parse(data.toString());
      if (msg.type === "WELCOME") {
        // Wait for snapshot then spawn
      } else if (msg.type === "STATE_SNAPSHOT") {
        ws.send(JSON.stringify({
          type: "INTENT",
          opId: `spawn-${Date.now()}`,
          intentType: "SPAWN_TOKEN",
          payload: { name, color: "#ff4444", at: { x, y, z } },
        }));
      } else if (msg.type === "ACK" && msg.accepted) {
        // Look for PATCH with the token
      } else if (msg.type === "PATCH") {
        const addOp = msg.patch?.find((op: any) => op.op === "add" && op.path.startsWith("/tokens/"));
        if (addOp) {
          tokenId = addOp.path.split("/").pop();
          ws.close();
        }
      }
    });

    ws.on("close", () => resolve(tokenId));
    ws.on("error", (err) => reject(err));

    setTimeout(() => {
      ws.close();
      resolve(null);
    }, 5000);
  });
}

// ---------------------------------------------------------------------------
// Smoke tests
// ---------------------------------------------------------------------------

async function run(): Promise<void> {
  console.log("=== World Ops Agent Smoke Test ===\n");

  // --- Health check ---
  console.log("--- Health ---");
  try {
    const health = await get("/health");
    check("GET /health returns 200", health.status === 200);
    check("agent is connected", health.body?.connected === true);
  } catch (err) {
    check("GET /health reachable", false, String(err));
    console.error("\nAgent not reachable. Ensure MCP server and agent are running.");
    process.exit(1);
  }

  // --- State ---
  console.log("\n--- State ---");
  const stateRes = await get("/v1/state");
  check("GET /v1/state returns 200", stateRes.status === 200);
  check("state has meta", !!stateRes.body?.meta);

  // --- Metrics ---
  console.log("\n--- Metrics ---");
  const metricsRes = await get("/metrics");
  check("GET /metrics returns 200", metricsRes.status === 200);
  check("metrics contain agent_connected", typeof metricsRes.body === "string" && metricsRes.body.includes("agent_connected"));

  // --- Spawn token via MCP ---
  console.log("\n--- Spawn Token (via MCP) ---");
  const tokenId = await spawnToken("SmokeHero", 0, 0, 0);
  check("token spawned", !!tokenId, tokenId ?? "null");

  if (!tokenId) {
    console.error("Cannot continue without token.");
    printSummary();
    return;
  }

  // --- Create obstacle ---
  console.log("\n--- Obstacle ---");
  const obsRes = await post("/v1/obstacles", {
    action: "create",
    pos: { x: 8, y: 8, z: 0 },
    size: { w: 2, h: 2, d: 1 },
    kind: "wall",
  });
  check("POST /v1/obstacles returns 202", obsRes.status === 202);
  await sleep(500);
  const obsJobRes = await get(`/v1/jobs/${obsRes.body.jobId}`);
  check("obstacle job completed", obsJobRes.body?.status === "completed");

  // --- Move token ---
  console.log("\n--- Move (0,0,0) → (5,0,0) ---");
  const moveRes = await post("/v1/move", {
    tokenId,
    to: { x: 5, y: 0, z: 0 },
    options: { maxStepsPerSecond: 50 },
  });
  check("POST /v1/move returns 202", moveRes.status === 202);
  const moveJobId = moveRes.body.jobId;

  // Poll until done
  let moveStatus = "queued";
  for (let i = 0; i < 30; i++) {
    await sleep(300);
    const jr = await get(`/v1/jobs/${moveJobId}`);
    moveStatus = jr.body?.status;
    if (moveStatus === "completed" || moveStatus === "failed" || moveStatus === "cancelled") break;
  }
  check("move job completed", moveStatus === "completed", `status=${moveStatus}`);

  // Verify position
  const stateAfterMove = await get("/v1/state");
  const movedToken = (stateAfterMove.body?.tokens as any[])?.find((t: any) => t.id === tokenId);
  check("token at (5,0,0)", movedToken?.pos?.x === 5 && movedToken?.pos?.y === 0, JSON.stringify(movedToken?.pos));

  // --- Fog ---
  console.log("\n--- Fog ---");
  const fogRes = await post("/v1/fog", {
    z: 0,
    mode: "brush",
    visibility: "reveal",
    cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }],
  });
  check("POST /v1/fog returns 202", fogRes.status === 202);
  await sleep(500);

  // --- Ping ---
  console.log("\n--- Ping ---");
  const pingRes = await post("/v1/ping", {
    at: { x: 3, y: 3, z: 0 },
    style: "danger",
  });
  check("POST /v1/ping returns 202", pingRes.status === 202);
  await sleep(500);
  const pingJobRes = await get(`/v1/jobs/${pingRes.body.jobId}`);
  check("ping job completed", pingJobRes.body?.status === "completed");

  // --- Jobs list ---
  console.log("\n--- Jobs ---");
  const jobsRes = await get("/v1/jobs");
  check("GET /v1/jobs returns array", Array.isArray(jobsRes.body));
  check("jobs list has entries", jobsRes.body?.length > 0);

  // --- Final metrics ---
  console.log("\n--- Final Metrics ---");
  const finalMetrics = await get("/metrics");
  check("intents_sent_total present", typeof finalMetrics.body === "string" && finalMetrics.body.includes("intents_sent_total"));
  check("move_steps_total present", typeof finalMetrics.body === "string" && finalMetrics.body.includes("move_steps_total"));

  printSummary();
}

function printSummary(): void {
  console.log(`\n${"=".repeat(40)}`);
  console.log(`Smoke test: ${passed} passed, ${failed} failed`);
  console.log(`${"=".repeat(40)}`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error("Smoke test error:", err);
  process.exit(1);
});
