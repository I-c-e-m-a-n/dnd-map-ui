#!/usr/bin/env node
/**
 * Headless smoke client for the MCP Map Server.
 *
 * Connects via WebSocket, performs spawn/move/block/collision validation,
 * and exits with code 0 on success, 1 on failure.
 *
 * Usage: node scripts/smoke_client.mjs [ws://localhost:9090]
 */

import WebSocket from "ws";

const WS_URL = process.argv[2] || "ws://localhost:9090";
const PROTOCOL_VERSION = "mcp-map/1";
const TIMEOUT_MS = 5000;

let opCounter = 0;
let passed = 0;
let failed = 0;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function nextOpId() {
  return `smoke-${++opCounter}-${Date.now().toString(36)}`;
}

function send(ws, msg) {
  ws.send(JSON.stringify(msg));
}

function waitForMessages(ws, count, timeoutMs = TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const msgs = [];
    const timer = setTimeout(() => {
      ws.removeListener("message", handler);
      reject(new Error(`Timeout waiting for ${count} messages (got ${msgs.length})`));
    }, timeoutMs);

    function handler(data) {
      msgs.push(JSON.parse(data.toString()));
      if (msgs.length >= count) {
        clearTimeout(timer);
        ws.removeListener("message", handler);
        resolve(msgs);
      }
    }
    ws.on("message", handler);
  });
}

/**
 * Send an intent and collect messages until we receive the ACK for our opId.
 * Accepted intents produce ACK + PATCH (2 msgs), rejected produce only ACK (1 msg).
 * We collect greedily with a short settle window after finding our ACK.
 */
async function sendIntent(ws, intentType, payload) {
  const opId = nextOpId();

  const msgs = await new Promise((resolve, reject) => {
    const collected = [];
    let ackFound = false;
    let settleTimer = null;

    const timer = setTimeout(() => {
      ws.removeListener("message", handler);
      if (settleTimer) clearTimeout(settleTimer);
      // Return what we have even on timeout
      resolve(collected);
    }, TIMEOUT_MS);

    function handler(data) {
      const msg = JSON.parse(data.toString());
      collected.push(msg);

      if (msg.type === "ACK" && msg.opId === opId) {
        ackFound = true;
        // Give a short window to collect any broadcast PATCH that follows
        if (settleTimer) clearTimeout(settleTimer);
        settleTimer = setTimeout(() => {
          clearTimeout(timer);
          ws.removeListener("message", handler);
          resolve(collected);
        }, 100);
      }
    }
    ws.on("message", handler);
    send(ws, { type: "INTENT", opId, intentType, payload });
  });

  const ack = msgs.find((m) => m.type === "ACK" && m.opId === opId);
  return { ack, msgs, opId };
}

function assert(condition, label) {
  if (condition) {
    passed++;
    console.log(`  PASS  ${label}`);
  } else {
    failed++;
    console.error(`  FAIL  ${label}`);
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  console.log(`\nSmoke client connecting to ${WS_URL}...\n`);

  const ws = await new Promise((resolve, reject) => {
    const socket = new WebSocket(WS_URL);
    socket.on("open", () => resolve(socket));
    socket.on("error", reject);
    setTimeout(() => reject(new Error("Connection timeout")), TIMEOUT_MS);
  });

  // --- Handshake ---
  console.log("=== Handshake ===");
  const handshakePromise = waitForMessages(ws, 2);
  send(ws, { type: "HELLO", clientId: "smoke-client", protocolVersion: PROTOCOL_VERSION });
  const [welcome, snapshot] = await handshakePromise;

  assert(welcome.type === "WELCOME", "WELCOME received");
  assert(welcome.protocolVersion === PROTOCOL_VERSION, `Protocol version = ${PROTOCOL_VERSION}`);
  assert(snapshot.type === "STATE_SNAPSHOT", "STATE_SNAPSHOT received");
  assert(typeof snapshot.seq === "number" && snapshot.seq >= 1, `Snapshot seq = ${snapshot.seq}`);

  // --- gameState in snapshot ---
  console.log("\n=== gameState in Snapshot ===");
  const gs = snapshot.gameState;
  assert(!!gs, "gameState field present in STATE_SNAPSHOT");
  assert(gs?.meta?.w === 20 && gs?.meta?.h === 15 && gs?.meta?.d === 4, `meta = ${gs?.meta?.w}x${gs?.meta?.h}x${gs?.meta?.d}`);
  assert(Array.isArray(gs?.tokens) && gs.tokens.length >= 3, `tokens: ${gs?.tokens?.length} (expected >= 3 demo)`);
  assert(Array.isArray(gs?.blocked) && gs.blocked.length >= 3, `blocked: ${gs?.blocked?.length} (expected >= 3 demo wall)`);
  // Verify tokens have 3D fields (fly, pos.z)
  const eagle = gs?.tokens?.find((t) => t.name === "Eagle");
  assert(eagle?.fly === true, `Eagle fly = ${eagle?.fly}`);
  assert(eagle?.pos?.z === 1, `Eagle pos.z = ${eagle?.pos?.z}`);

  // --- Spawn token ---
  console.log("\n=== Spawn Token ===");
  const { ack: spawnAck, msgs: spawnMsgs } = await sendIntent(ws, "SPAWN_TOKEN", {
    name: "SmokeTest",
    color: "#e74c3c",
    fly: false,
    at: { x: 0, y: 0, z: 0 },
  });

  assert(spawnAck?.accepted === true, "SPAWN_TOKEN accepted");
  const spawnPatch = spawnMsgs.find((m) => m.type === "PATCH");
  assert(!!spawnPatch, "PATCH received after spawn");

  // Extract spawned token ID from patch
  const addOp = spawnPatch?.patch?.find((op) => op.op === "add" && op.path.startsWith("/tokens/"));
  const tokenId = addOp?.value?.id;
  assert(!!tokenId, `Token ID extracted: ${tokenId}`);

  // --- Valid move (adjacent) ---
  console.log("\n=== Valid Move ===");
  const { ack: moveAck } = await sendIntent(ws, "MOVE_TOKEN", {
    id: tokenId,
    to: { x: 1, y: 0, z: 0 },
  });
  assert(moveAck?.accepted === true, "MOVE_TOKEN (0,0,0 → 1,0,0) accepted");

  // --- Move into blocked cell ---
  console.log("\n=== Block + Collision ===");
  // Block cell (2,0,0)
  const { ack: blockAck } = await sendIntent(ws, "CREATE_BLOCK", { x: 2, y: 0, z: 0 });
  assert(blockAck?.accepted === true, "CREATE_BLOCK (2,0,0) accepted");

  // Try to move into blocked cell
  const { ack: blockedMoveAck } = await sendIntent(ws, "MOVE_TOKEN", {
    id: tokenId,
    to: { x: 2, y: 0, z: 0 },
  });
  assert(blockedMoveAck?.accepted === false, "MOVE into blocked cell rejected");
  assert(blockedMoveAck?.reason === "MOVE_BLOCKED", `Reason = ${blockedMoveAck?.reason}`);

  // --- Non-adjacent move ---
  console.log("\n=== Non-Adjacent Move ===");
  const { ack: nonAdjAck } = await sendIntent(ws, "MOVE_TOKEN", {
    id: tokenId,
    to: { x: 5, y: 5, z: 0 },
  });
  assert(nonAdjAck?.accepted === false, "Non-adjacent move rejected");
  assert(nonAdjAck?.reason === "MOVE_NOT_ADJACENT", `Reason = ${nonAdjAck?.reason}`);

  // --- Fly check ---
  console.log("\n=== Fly Check ===");
  // Token does not have fly, try Z move
  const { ack: noFlyAck } = await sendIntent(ws, "MOVE_TOKEN", {
    id: tokenId,
    to: { x: 1, y: 0, z: 1 },
  });
  assert(noFlyAck?.accepted === false, "Z-move without fly rejected");
  assert(noFlyAck?.reason === "MOVE_NO_FLY", `Reason = ${noFlyAck?.reason}`);

  // Enable fly
  const { ack: flyAck } = await sendIntent(ws, "SET_TOKEN_FLY", {
    id: tokenId,
    fly: true,
  });
  assert(flyAck?.accepted === true, "SET_TOKEN_FLY accepted");

  // Now Z-move should work
  const { ack: flyMoveAck } = await sendIntent(ws, "MOVE_TOKEN", {
    id: tokenId,
    to: { x: 1, y: 0, z: 1 },
  });
  assert(flyMoveAck?.accepted === true, "Z-move with fly accepted");

  // --- Spawn second token + occupation collision ---
  console.log("\n=== Occupation Collision ===");
  const { ack: spawn2Ack, msgs: spawn2Msgs } = await sendIntent(ws, "SPAWN_TOKEN", {
    name: "Blocker",
    color: "#3498db",
    at: { x: 1, y: 1, z: 1 },
  });
  assert(spawn2Ack?.accepted === true, "SPAWN second token accepted");

  const addOp2 = spawn2Msgs.find((m) => m.type === "PATCH")?.patch?.find(
    (op) => op.op === "add" && op.path.startsWith("/tokens/")
  );
  const token2Id = addOp2?.value?.id;

  // Try to move token1 into token2's cell
  const { ack: occupiedAck } = await sendIntent(ws, "MOVE_TOKEN", {
    id: tokenId,
    to: { x: 1, y: 1, z: 1 },
  });
  assert(occupiedAck?.accepted === false, "Move into occupied cell rejected");
  assert(occupiedAck?.reason === "MOVE_OCCUPIED", `Reason = ${occupiedAck?.reason}`);

  // --- Text command ---
  console.log("\n=== Text Command ===");
  const { ack: cmdAck } = await sendIntent(ws, "TEXT_COMMAND", {
    text: "/block 3 3 0",
  });
  assert(cmdAck?.accepted === true, "TEXT_COMMAND /block 3 3 0 accepted");

  const { ack: badCmdAck } = await sendIntent(ws, "TEXT_COMMAND", {
    text: "/invalid_command",
  });
  assert(badCmdAck?.accepted === false, "Invalid command rejected");
  assert(badCmdAck?.reason === "COMMAND_PARSE_ERROR", `Reason = ${badCmdAck?.reason}`);

  // --- Unblock ---
  console.log("\n=== Unblock ===");
  const { ack: unblockAck } = await sendIntent(ws, "CLEAR_BLOCK", { x: 2, y: 0, z: 0 });
  assert(unblockAck?.accepted === true, "CLEAR_BLOCK (2,0,0) accepted");

  // --- Resync ---
  console.log("\n=== Resync ===");
  const resyncPromise = waitForMessages(ws, 1);
  send(ws, { type: "RESYNC_REQUEST", lastSeqSeen: 0 });
  const [resyncSnap] = await resyncPromise;
  assert(resyncSnap.type === "STATE_SNAPSHOT", "RESYNC yields STATE_SNAPSHOT");

  // --- Done ---
  ws.close();

  console.log(`\n========================================`);
  console.log(`  Passed: ${passed}  Failed: ${failed}`);
  console.log(`========================================\n`);

  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("\nSmoke client fatal error:", err.message);
  process.exit(1);
});
