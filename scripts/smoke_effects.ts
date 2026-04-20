/**
 * Smoke test for the Effects system.
 *
 * Connects to the MCP server, creates effects via intents, verifies
 * EFFECT_CREATED events, waits for TTL expiry, and verifies EFFECT_DELETED.
 *
 * Usage:
 *   npx tsx scripts/smoke_effects.ts [ws://localhost:9090]
 */

import WebSocket from "ws";
import { PROTOCOL_VERSION } from "@dnd-map/shared";

const WS_URL = process.argv[2] ?? "ws://localhost:9090";
const TIMEOUT_MS = 15_000;

let opCounter = 0;
function nextOpId(): string {
  return `smoke-fx-${++opCounter}-${Date.now().toString(36)}`;
}

function send(ws: WebSocket, msg: Record<string, unknown>): void {
  ws.send(JSON.stringify(msg));
}

function waitFor(
  ws: WebSocket,
  predicate: (msg: any) => boolean,
  timeoutMs = 5000
): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.removeListener("message", handler);
      reject(new Error(`Timeout waiting for message (${timeoutMs}ms)`));
    }, timeoutMs);

    function handler(data: WebSocket.Data) {
      try {
        const msg = JSON.parse(data.toString());
        if (predicate(msg)) {
          clearTimeout(timer);
          ws.removeListener("message", handler);
          resolve(msg);
        }
      } catch { /* ignore parse errors */ }
    }

    ws.on("message", handler);
  });
}

async function main() {
  console.log(`[smoke_effects] Connecting to ${WS_URL}...`);

  const ws = new WebSocket(WS_URL);

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Connection timeout")), 5000);
    ws.on("open", () => { clearTimeout(timer); resolve(); });
    ws.on("error", (err) => { clearTimeout(timer); reject(err); });
  });

  // HELLO
  send(ws, { type: "HELLO", clientId: "smoke-fx", protocolVersion: PROTOCOL_VERSION });

  // Wait for WELCOME
  const welcome = await waitFor(ws, (m) => m.type === "WELCOME");
  console.log(`[smoke_effects] Connected. Session: ${welcome.sessionId}`);

  // Wait for STATE_SNAPSHOT
  await waitFor(ws, (m) => m.type === "STATE_SNAPSHOT");
  console.log("[smoke_effects] Received snapshot.");

  // -----------------------------------------------------------------------
  // Test 1: CREATE_EFFECT → EFFECT_CREATED
  // -----------------------------------------------------------------------
  console.log("\n[Test 1] CREATE_EFFECT sphere...");
  const createOpId = nextOpId();
  send(ws, {
    type: "INTENT",
    opId: createOpId,
    intentType: "CREATE_EFFECT",
    payload: {
      kind: "spell_sphere",
      anchor: { type: "world", pos: { x: 5, y: 5, z: 0 } },
      shape: { type: "sphere", radiusCells: 3 },
      style: { palette: "fire", intensity: 0.8, opacity: 0.6 },
      ttlMs: 2000,
    },
  });

  const createAck = await waitFor(ws, (m) => m.type === "ACK" && m.opId === createOpId);
  console.assert(createAck.accepted === true, "CREATE_EFFECT should be accepted");
  console.log("  ACK: accepted =", createAck.accepted);

  const effectCreated = await waitFor(ws, (m) => m.type === "EFFECT_CREATED");
  console.assert(effectCreated.effect.kind === "spell_sphere", "Kind should be spell_sphere");
  console.assert(effectCreated.effect.timing.ttlMs === 2000, "TTL should be 2000");
  const effectId = effectCreated.effect.id;
  console.log("  EFFECT_CREATED: id =", effectId, "kind =", effectCreated.effect.kind);

  // -----------------------------------------------------------------------
  // Test 2: UPDATE_EFFECT → EFFECT_UPDATED
  // -----------------------------------------------------------------------
  console.log("\n[Test 2] UPDATE_EFFECT (change palette to ice)...");
  const updateOpId = nextOpId();
  send(ws, {
    type: "INTENT",
    opId: updateOpId,
    intentType: "UPDATE_EFFECT",
    payload: {
      id: effectId,
      style: { palette: "ice" },
    },
  });

  const updateAck = await waitFor(ws, (m) => m.type === "ACK" && m.opId === updateOpId);
  console.assert(updateAck.accepted === true, "UPDATE_EFFECT should be accepted");
  console.log("  ACK: accepted =", updateAck.accepted);

  const effectUpdated = await waitFor(ws, (m) => m.type === "EFFECT_UPDATED");
  console.assert(effectUpdated.effect.style.palette === "ice", "Palette should be ice after update");
  console.log("  EFFECT_UPDATED: palette =", effectUpdated.effect.style.palette);

  // -----------------------------------------------------------------------
  // Test 3: TTL expiry → EFFECT_DELETED (reason: expired)
  // -----------------------------------------------------------------------
  console.log("\n[Test 3] Waiting for TTL expiry (2s)...");
  const effectDeleted = await waitFor(ws, (m) => m.type === "EFFECT_DELETED" && m.id === effectId, 5000);
  console.assert(effectDeleted.reason === "expired", "Reason should be 'expired'");
  console.log("  EFFECT_DELETED: id =", effectDeleted.id, "reason =", effectDeleted.reason);

  // -----------------------------------------------------------------------
  // Test 4: CREATE + DELETE_EFFECT (manual)
  // -----------------------------------------------------------------------
  console.log("\n[Test 4] CREATE + manual DELETE...");
  const create2OpId = nextOpId();
  send(ws, {
    type: "INTENT",
    opId: create2OpId,
    intentType: "CREATE_EFFECT",
    payload: {
      kind: "aura_ring",
      anchor: { type: "world", pos: { x: 3, y: 3, z: 0 } },
      shape: { type: "ring", radiusCells: 2 },
      style: { palette: "holy", intensity: 0.7, opacity: 0.5 },
      ttlMs: 0, // persistent
    },
  });

  const ack2 = await waitFor(ws, (m) => m.type === "ACK" && m.opId === create2OpId);
  console.assert(ack2.accepted, "Second CREATE should be accepted");
  const created2 = await waitFor(ws, (m) => m.type === "EFFECT_CREATED");
  const id2 = created2.effect.id;
  console.log("  Created persistent effect:", id2);

  const deleteOpId = nextOpId();
  send(ws, {
    type: "INTENT",
    opId: deleteOpId,
    intentType: "DELETE_EFFECT",
    payload: { id: id2 },
  });

  const deleteAck = await waitFor(ws, (m) => m.type === "ACK" && m.opId === deleteOpId);
  console.assert(deleteAck.accepted, "DELETE should be accepted");
  const deleted2 = await waitFor(ws, (m) => m.type === "EFFECT_DELETED" && m.id === id2);
  console.assert(deleted2.reason === "manual", "Reason should be 'manual'");
  console.log("  DELETE_EFFECT: id =", deleted2.id, "reason =", deleted2.reason);

  // -----------------------------------------------------------------------
  // Test 5: DELETE non-existent → rejected
  // -----------------------------------------------------------------------
  console.log("\n[Test 5] DELETE non-existent effect...");
  const badDeleteOpId = nextOpId();
  send(ws, {
    type: "INTENT",
    opId: badDeleteOpId,
    intentType: "DELETE_EFFECT",
    payload: { id: "nonexistent_id" },
  });

  const badAck = await waitFor(ws, (m) => m.type === "ACK" && m.opId === badDeleteOpId);
  console.assert(badAck.accepted === false, "DELETE non-existent should be rejected");
  console.assert(badAck.reason === "EFFECT_NOT_FOUND", "Reason should be EFFECT_NOT_FOUND");
  console.log("  Rejected:", badAck.reason);

  // -----------------------------------------------------------------------
  // Done
  // -----------------------------------------------------------------------
  console.log("\n[smoke_effects] All tests passed.");
  ws.close(1000, "smoke done");
  process.exit(0);
}

const timer = setTimeout(() => {
  console.error("[smoke_effects] Global timeout exceeded");
  process.exit(1);
}, TIMEOUT_MS);

main().catch((err) => {
  console.error("[smoke_effects] FAILED:", err.message);
  process.exit(1);
}).finally(() => clearTimeout(timer));
