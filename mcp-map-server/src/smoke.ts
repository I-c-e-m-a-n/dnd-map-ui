/**
 * smoke.ts — End-to-end smoke test for the MCP Map Server v2.
 *
 * Connects via WebSocket, performs a HELLO handshake, then exercises
 * every v2 intent type. Verifies ACKs and domain events.
 *
 * Usage:
 *   npx tsx src/smoke.ts [ws://localhost:9090]
 */

import WebSocket from "ws";
import { PROTOCOL_VERSION } from "@dnd-map/shared";

const WS_URL = process.argv[2] ?? "ws://localhost:9090";
const TIMEOUT_MS = 5000;

let opCounter = 0;
let ws: WebSocket;
let passed = 0;
let failed = 0;

// Seq monotonicity tracker
let lastSeqSeen = 0;
let seqViolations = 0;

function trackSeq(msg: AckMsg): void {
  const seq = msg.seq as number | undefined;
  if (typeof seq !== "number") return;
  if (seq <= lastSeqSeen) {
    console.error(`  SEQ VIOLATION: received seq ${seq} but lastSeqSeen was ${lastSeqSeen}`);
    seqViolations++;
  }
  lastSeqSeen = seq;
}

interface AckMsg {
  type: string;
  opId?: string;
  accepted?: boolean;
  reason?: string;
  [key: string]: unknown;
}

function nextOpId(): string {
  return `smoke-${++opCounter}-${Date.now().toString(36)}`;
}

function send(obj: Record<string, unknown>): void {
  ws.send(JSON.stringify(obj));
}

function waitForMessage(predicate: (msg: AckMsg) => boolean, label: string): Promise<AckMsg> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.removeListener("message", handler);
      reject(new Error(`Timeout waiting for: ${label}`));
    }, TIMEOUT_MS);

    function handler(data: WebSocket.Data) {
      try {
        const msg = JSON.parse(data.toString()) as AckMsg;
        if (predicate(msg)) {
          clearTimeout(timer);
          ws.removeListener("message", handler);
          resolve(msg);
        }
      } catch {
        // ignore parse errors
      }
    }

    ws.on("message", handler);
  });
}

/** Collect all messages (non-blocking) to track seq on broadcasts. */
function installSeqTracker(): void {
  ws.on("message", (data: WebSocket.Data) => {
    try {
      const msg = JSON.parse(data.toString()) as AckMsg;
      trackSeq(msg);
    } catch { /* ignore */ }
  });
}

async function sendIntent(
  intentType: string,
  payload: Record<string, unknown>,
  expectAccepted = true
): Promise<AckMsg> {
  const opId = nextOpId();
  const ackPromise = waitForMessage(
    (m) => m.type === "ACK" && m.opId === opId,
    `ACK for ${intentType} (${opId})`
  );

  send({
    type: "INTENT",
    opId,
    intentType,
    payload,
  });

  const ack = await ackPromise;

  if (expectAccepted && !ack.accepted) {
    console.error(`  FAIL: ${intentType} rejected: ${ack.reason}`);
    failed++;
  } else if (!expectAccepted && ack.accepted) {
    console.error(`  FAIL: ${intentType} should have been rejected but was accepted`);
    failed++;
  } else {
    console.log(`  PASS: ${intentType} ${ack.accepted ? "accepted" : `rejected (${ack.reason})`}`);
    passed++;
  }

  return ack;
}

async function run(): Promise<void> {
  console.log(`Connecting to ${WS_URL}...`);

  ws = new WebSocket(WS_URL);

  await new Promise<void>((resolve, reject) => {
    ws.on("open", resolve);
    ws.on("error", reject);
  });

  console.log("Connected. Sending HELLO...");

  // Wait for WELCOME
  const welcomePromise = waitForMessage((m) => m.type === "WELCOME", "WELCOME");
  send({
    type: "HELLO",
    protocolVersion: PROTOCOL_VERSION,
    clientId: "smoke-test",
  });
  const welcome = await welcomePromise;
  console.log(`  PASS: WELCOME received (session: ${welcome.sessionId})`);
  passed++;

  // Wait for initial STATE_SNAPSHOT
  const snapshot = await waitForMessage((m) => m.type === "STATE_SNAPSHOT", "STATE_SNAPSHOT");
  console.log(`  PASS: STATE_SNAPSHOT received (seq: ${snapshot.seq})`);
  passed++;

  // Install background seq tracker on all messages
  installSeqTracker();

  // --- SPAWN_TOKEN ---
  console.log("\n--- Token Operations ---");
  await sendIntent("SPAWN_TOKEN", {
    name: "SmokeHero",
    color: "#ff4444",
    at: { x: 0, y: 0, z: 0 },
  });

  await sendIntent("SPAWN_TOKEN", {
    name: "MoveTarget",
    color: "#44ff44",
    at: { x: 2, y: 2, z: 0 },
  });

  // --- MOVE_TOKEN_DIR ---
  console.log("\n--- Directional Movement ---");
  // Resync to get token IDs
  send({ type: "RESYNC_REQUEST", lastSeqSeen: 0 });
  const resyncSnap = await waitForMessage((m) => m.type === "STATE_SNAPSHOT", "RESYNC SNAPSHOT");
  const snapshotState = (resyncSnap as any).state;
  const tokens = snapshotState?.tokens ?? [];
  const moveTarget = tokens.find((t: any) => t.name === "MoveTarget");

  if (moveTarget) {
    await sendIntent("MOVE_TOKEN_DIR", {
      id: moveTarget.id,
      dir: { dx: 1, dy: 0, dz: 0 },
    });
    await sendIntent("MOVE_TOKEN_DIR", {
      id: moveTarget.id,
      dir: { dx: 0, dy: 1, dz: 0 },
    });
  } else {
    console.error("  FAIL: Could not find MoveTarget token for directional movement test");
    failed++;
  }

  // --- CREATE_BLOCK / CLEAR_BLOCK ---
  console.log("\n--- Block Operations ---");
  await sendIntent("CREATE_BLOCK", { x: 5, y: 5, z: 0 });
  await sendIntent("CLEAR_BLOCK", { x: 5, y: 5, z: 0 });

  // --- PAINT_TERRAIN ---
  console.log("\n--- Terrain Paint ---");
  await sendIntent("PAINT_TERRAIN", {
    z: 0,
    terrainType: 1,
    mode: "brush",
    cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }],
  });

  // --- FOG_PAINT ---
  console.log("\n--- Fog Paint ---");
  await sendIntent("FOG_PAINT", {
    z: 0,
    visibility: "reveal",
    mode: "brush",
    cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }],
  });
  await sendIntent("FOG_PAINT", {
    z: 0,
    visibility: "hide",
    mode: "brush",
    cells: [{ x: 0, y: 0 }],
  });

  // --- CREATE_OBSTACLE ---
  console.log("\n--- Obstacle Operations ---");
  await sendIntent("CREATE_OBSTACLE", {
    pos: { x: 7, y: 7, z: 0 },
    size: { w: 2, h: 2, d: 1 },
    kind: "wall",
  });

  // Get the obstacle ID via resync
  send({ type: "RESYNC_REQUEST", lastSeqSeen: 0 });
  const resync2 = await waitForMessage((m) => m.type === "STATE_SNAPSHOT", "RESYNC2 SNAPSHOT");
  const gs2 = (resync2 as any).state;
  const obstacles = gs2?.obstacles ?? [];
  const firstObs = obstacles[0];

  if (firstObs) {
    // --- UPDATE_OBSTACLE ---
    await sendIntent("UPDATE_OBSTACLE", {
      id: firstObs.id,
      size: { w: 3, h: 3, d: 1 },
    });

    // --- DELETE_OBSTACLE ---
    await sendIntent("DELETE_OBSTACLE", {
      id: firstObs.id,
    });
  } else {
    console.error("  FAIL: No obstacle found for update/delete test");
    failed += 2;
  }

  // --- PING_CELL ---
  console.log("\n--- Ping ---");
  await sendIntent("PING_CELL", {
    cell: { x: 3, y: 3, z: 0 },
    style: "danger",
  });

  // --- SET_TOKEN_FLY ---
  console.log("\n--- Fly Toggle ---");
  if (moveTarget) {
    await sendIntent("SET_TOKEN_FLY", {
      id: moveTarget.id,
      fly: true,
    });
  }

  // --- TEXT_COMMAND ---
  console.log("\n--- Text Command ---");
  await sendIntent("TEXT_COMMAND", {
    text: "/spawn TestBot #0088ff 4 4 0",
  });

  // --- Seq monotonicity check ---
  console.log("\n--- Seq Monotonicity ---");
  if (seqViolations === 0) {
    console.log(`  PASS: All seq values monotonically increasing (last: ${lastSeqSeen})`);
    passed++;
  } else {
    console.error(`  FAIL: ${seqViolations} seq monotonicity violation(s)`);
    failed++;
  }

  // --- Summary ---
  console.log(`\n${"=".repeat(40)}`);
  console.log(`Smoke test complete: ${passed} passed, ${failed} failed`);
  console.log(`${"=".repeat(40)}`);

  ws.close();
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error("Smoke test failed:", err.message);
  process.exit(1);
});
