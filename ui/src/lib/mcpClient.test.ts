import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { McpClient, type McpClientEvent, type McpConnectionState } from "./mcpClient.js";
import {
  MockWebSocket,
  createMockMcpClient,
  doMockHandshake,
  type MockMcpClientResult,
} from "./mcpClient.mock.js";
import type { S2C_Ack } from "@dnd-map/shared";

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

let mock: MockMcpClientResult;
let client: McpClient;
let getMockWs: () => MockWebSocket;
const origWs = globalThis.WebSocket;

beforeEach(() => {
  vi.useFakeTimers();
  MockWebSocket.reset();
  mock = createMockMcpClient();
  client = mock.client;
  getMockWs = mock.getMockWs;
});

afterEach(() => {
  client.close();
  (globalThis as any).WebSocket = origWs;
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function collectEvents(c: McpClient): McpClientEvent[] {
  const events: McpClientEvent[] = [];
  c.subscribe((e) => events.push(e));
  return events;
}

function stateChanges(events: McpClientEvent[]): McpConnectionState[] {
  return events
    .filter((e) => e.type === "state_change")
    .map((e) => e.connectionState!);
}

// ---------------------------------------------------------------------------
// Connection & handshake
// ---------------------------------------------------------------------------

describe("connection & handshake", () => {
  it("transitions through connecting → hello_sent → connected", () => {
    const events = collectEvents(client);
    client.connect("ws://fake");
    expect(stateChanges(events)).toEqual(["connecting"]);

    const ws = getMockWs();
    ws.triggerOpen();
    expect(stateChanges(events)).toEqual(["connecting", "hello_sent"]);

    // HELLO should have been sent
    expect(ws.sent).toHaveLength(1);
    const hello = JSON.parse(ws.sent[0]);
    expect(hello.type).toBe("HELLO");
    expect(hello.protocolVersion).toBe("mcp-map/2");

    // Inject WELCOME
    ws.injectServerMessage({
      type: "WELCOME",
      seq: 0,
      sessionId: "s1",
      protocolVersion: "mcp-map/1",
      serverTime: Date.now(),
    });

    expect(stateChanges(events)).toEqual([
      "connecting",
      "hello_sent",
      "connected",
    ]);
    expect(client.connectionState).toBe("connected");
  });

  it("emits snapshot event on STATE_SNAPSHOT", () => {
    const events = collectEvents(client);
    doMockHandshake(client, getMockWs);

    const snapEvent = events.find((e) => e.type === "snapshot");
    expect(snapEvent).toBeDefined();
    expect(snapEvent!.snapshot).toBeDefined();
    expect(snapEvent!.seq).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Reconnect
// ---------------------------------------------------------------------------

describe("reconnect", () => {
  it("transitions to reconnecting on unexpected close", () => {
    const events = collectEvents(client);
    const ws = doMockHandshake(client, getMockWs);

    // Simulate unexpected close
    ws.triggerClose();
    expect(stateChanges(events)).toContain("reconnecting");
  });

  it("sends HELLO again on reconnect", () => {
    doMockHandshake(client, getMockWs);
    const ws1 = getMockWs();
    ws1.triggerClose();

    // Advance past reconnect delay
    vi.advanceTimersByTime(100);

    const ws2 = getMockWs();
    expect(ws2).not.toBe(ws1);
    ws2.triggerOpen();

    // ws2 should have sent HELLO
    const hello = JSON.parse(ws2.sent[0]);
    expect(hello.type).toBe("HELLO");
  });

  it("sends RESYNC_REQUEST after reconnect WELCOME if had previous seq", () => {
    const events = collectEvents(client);
    // Initial handshake gets seq=1 from STATE_SNAPSHOT
    doMockHandshake(client, getMockWs);
    expect(client.currentSeq).toBe(1);

    const ws1 = getMockWs();
    ws1.triggerClose();
    vi.advanceTimersByTime(100);

    const ws2 = getMockWs();
    ws2.triggerOpen();

    // Inject new WELCOME
    ws2.injectServerMessage({
      type: "WELCOME",
      seq: 0,
      sessionId: "s2",
      protocolVersion: "mcp-map/1",
      serverTime: Date.now(),
    });

    // Should have sent HELLO + RESYNC_REQUEST
    expect(ws2.sent).toHaveLength(2);
    const resync = JSON.parse(ws2.sent[1]);
    expect(resync.type).toBe("RESYNC_REQUEST");
    expect(resync.lastSeqSeen).toBe(1);

    const resyncEvent = events.find((e) => e.type === "resync_requested");
    expect(resyncEvent).toBeDefined();
  });

  it("uses exponential backoff", () => {
    doMockHandshake(client, getMockWs);

    // First close: reconnectAttempt=0 → delay = 10 * 2^0 = 10ms
    getMockWs().triggerClose();
    const ws1ref = getMockWs();

    vi.advanceTimersByTime(5);
    expect(getMockWs()).toBe(ws1ref); // Not yet

    vi.advanceTimersByTime(6);
    const ws2 = getMockWs();
    expect(ws2).not.toBe(ws1ref); // Reconnected

    // Complete handshake on ws2 — this resets reconnectAttempt to 0
    ws2.triggerOpen();
    ws2.injectServerMessage({
      type: "WELCOME",
      seq: 0,
      sessionId: "s2",
      protocolVersion: "mcp-map/1",
      serverTime: Date.now(),
    });

    // Second close: reconnectAttempt reset to 0 by WELCOME → delay = 10ms again
    ws2.triggerClose();
    const ws2ref = getMockWs();

    vi.advanceTimersByTime(5);
    expect(getMockWs()).toBe(ws2ref); // Not yet

    vi.advanceTimersByTime(6);
    expect(getMockWs()).not.toBe(ws2ref); // Reconnected
  });

  it("does not reconnect after intentional close()", () => {
    doMockHandshake(client, getMockWs);
    client.close();

    vi.advanceTimersByTime(60_000);

    // State should be disconnected, not reconnecting
    expect(client.connectionState).toBe("disconnected");
  });
});

// ---------------------------------------------------------------------------
// Seq gap detection
// ---------------------------------------------------------------------------

describe("seq tracking", () => {
  it("detects seq gap and sends RESYNC_REQUEST", () => {
    const events = collectEvents(client);
    const ws = doMockHandshake(client, getMockWs);
    expect(client.currentSeq).toBe(1);

    // Inject PATCH with seq=3 (gap — expected seq=2)
    ws.injectServerMessage({
      type: "PATCH",
      seq: 3,
      patch: [{ op: "replace", path: "/tokens/t1/pos", value: { x: 1, y: 2, z: 0 } }],
    });

    // Should have sent RESYNC_REQUEST
    const lastSent = ws.sent[ws.sent.length - 1];
    const resync = JSON.parse(lastSent);
    expect(resync.type).toBe("RESYNC_REQUEST");
    expect(resync.lastSeqSeen).toBe(1);

    // seq should NOT have advanced (gap patch is discarded)
    expect(client.currentSeq).toBe(1);

    const resyncEvent = events.find((e) => e.type === "resync_requested");
    expect(resyncEvent).toBeDefined();
  });

  it("accepts sequential patches without resync", () => {
    const events = collectEvents(client);
    const ws = doMockHandshake(client, getMockWs);

    ws.injectServerMessage({
      type: "PATCH",
      seq: 2,
      patch: [{ op: "add", path: "/tokens/t1", value: {} }],
    });
    ws.injectServerMessage({
      type: "PATCH",
      seq: 3,
      patch: [{ op: "replace", path: "/tokens/t1/pos", value: { x: 5, y: 5, z: 0 } }],
    });

    expect(client.currentSeq).toBe(3);
    const patchEvents = events.filter((e) => e.type === "patch");
    expect(patchEvents).toHaveLength(2);

    const resyncEvents = events.filter((e) => e.type === "resync_requested");
    expect(resyncEvents).toHaveLength(0);
  });

  it("STATE_SNAPSHOT resets seq baseline", () => {
    const ws = doMockHandshake(client, getMockWs);

    // Inject patches to advance seq
    ws.injectServerMessage({
      type: "PATCH",
      seq: 2,
      patch: [{ op: "add", path: "/tokens/t1", value: {} }],
    });
    expect(client.currentSeq).toBe(2);

    // STATE_SNAPSHOT at seq=10 should reset baseline (no gap detection)
    ws.injectServerMessage({
      type: "STATE_SNAPSHOT",
      seq: 10,
      state: {
        id: "s1",
        name: "Resynced",
        grid: { cellPx: 70, cols: 10, rows: 10, color: "#2a2a2a" },
        tokens: [],
        walls: [],
        fog: { mode: "hidden", revealedRects: [] },
        bgColor: "#1a1a2e",
        version: 0,
      },
    });
    expect(client.currentSeq).toBe(10);

    // Next patch at seq=11 should be fine
    ws.injectServerMessage({
      type: "PATCH",
      seq: 11,
      patch: [{ op: "add", path: "/tokens/t2", value: {} }],
    });
    expect(client.currentSeq).toBe(11);
  });
});

// ---------------------------------------------------------------------------
// Pending ops & ACK
// ---------------------------------------------------------------------------

describe("pending ops", () => {
  it("resolves on ACK accepted", async () => {
    const ws = doMockHandshake(client, getMockWs);

    const { opId, promise } = client.sendIntent("MOVE_TOKEN", { id: "t1", to: { x: 1, y: 0, z: 0 } });
    expect(client.pendingCount).toBe(1);
    expect(opId).toBeTruthy();

    // Extract opId from sent message
    const intentMsg = JSON.parse(ws.sent[ws.sent.length - 1]);
    expect(intentMsg.type).toBe("INTENT");
    expect(intentMsg.opId).toBe(opId);

    // Inject ACK
    ws.injectServerMessage({
      type: "ACK",
      opId: intentMsg.opId,
      accepted: true,
    });

    const ack = await promise;
    expect(ack.accepted).toBe(true);
    expect(client.pendingCount).toBe(0);
  });

  it("resolves on ACK rejected with reason", async () => {
    const ws = doMockHandshake(client, getMockWs);

    const { promise } = client.sendIntent("MOVE_TOKEN", { id: "t1", to: { x: 99, y: 0, z: 0 } });
    const intentMsg = JSON.parse(ws.sent[ws.sent.length - 1]);

    ws.injectServerMessage({
      type: "ACK",
      opId: intentMsg.opId,
      accepted: false,
      reason: "MOVE_OUT_OF_BOUNDS",
    });

    const ack = await promise;
    expect(ack.accepted).toBe(false);
    expect(ack.reason).toBe("MOVE_OUT_OF_BOUNDS");
  });

  it("rejects on ERROR with opId", async () => {
    const ws = doMockHandshake(client, getMockWs);

    const { promise } = client.sendIntent("MOVE_TOKEN", { id: "t1", to: { x: 0, y: 0, z: 0 } });
    const intentMsg = JSON.parse(ws.sent[ws.sent.length - 1]);

    ws.injectServerMessage({
      type: "ERROR",
      opId: intentMsg.opId,
      code: "INTERNAL",
      message: "Boom",
    });

    await expect(promise).rejects.toThrow("Boom");
    expect(client.pendingCount).toBe(0);
  });

  it("times out pending op", async () => {
    doMockHandshake(client, getMockWs);

    const { promise } = client.sendIntent("MOVE_TOKEN", { id: "t1", to: { x: 1, y: 0, z: 0 } });
    expect(client.pendingCount).toBe(1);

    // Advance past the op timeout (500ms in mock config)
    vi.advanceTimersByTime(600);

    await expect(promise).rejects.toThrow("timed out");
    expect(client.pendingCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Backpressure
// ---------------------------------------------------------------------------

describe("backpressure", () => {
  it("rejects when too many ops in flight", async () => {
    const { client: bpClient, getMockWs: getWs } = createMockMcpClient({
      maxInFlight: 2,
    });
    const ws = doMockHandshake(bpClient, getWs);

    // Send 2 intents (max) — hold references to resolve later
    const h1 = bpClient.sendIntent("A", {});
    const h2 = bpClient.sendIntent("B", {});
    expect(bpClient.pendingCount).toBe(2);

    // Third should be rejected
    await expect(bpClient.sendIntent("C", {}).promise).rejects.toThrow("Backpressure");

    // Resolve pending ops to avoid unhandled rejections
    const sent = ws.sent.filter((s) => s.includes('"INTENT"'));
    for (const s of sent) {
      const msg = JSON.parse(s);
      ws.injectServerMessage({ type: "ACK", opId: msg.opId, accepted: true });
    }
    await h1.promise;
    await h2.promise;

    bpClient.close();
  });

  it("allows new intents after pending ops resolve", async () => {
    const { client: bpClient, getMockWs: getWs } = createMockMcpClient({
      maxInFlight: 1,
    });
    const ws = doMockHandshake(bpClient, getWs);

    const h1 = bpClient.sendIntent("A", {});
    const intentMsg = JSON.parse(ws.sent[ws.sent.length - 1]);

    // Reject second while first is pending
    await expect(bpClient.sendIntent("B", {}).promise).rejects.toThrow("Backpressure");

    // Resolve first
    ws.injectServerMessage({
      type: "ACK",
      opId: intentMsg.opId,
      accepted: true,
    });
    await h1.promise;

    // Now we can send again
    const h2 = bpClient.sendIntent("C", {});
    expect(bpClient.pendingCount).toBe(1);

    // Resolve second
    const intent2 = JSON.parse(ws.sent[ws.sent.length - 1]);
    ws.injectServerMessage({
      type: "ACK",
      opId: intent2.opId,
      accepted: true,
    });
    const ack2 = await h2.promise;
    expect(ack2.accepted).toBe(true);

    bpClient.close();
  });
});

// ---------------------------------------------------------------------------
// sendIntent before connected
// ---------------------------------------------------------------------------

describe("sendIntent guards", () => {
  it("rejects if not connected", async () => {
    await expect(client.sendIntent("FOO", {}).promise).rejects.toThrow("Not connected");
  });

  it("rejects if in hello_sent state", async () => {
    client.connect("ws://fake");
    getMockWs().triggerOpen();
    expect(client.connectionState).toBe("hello_sent");
    await expect(client.sendIntent("FOO", {}).promise).rejects.toThrow("Not connected");
  });
});

// ---------------------------------------------------------------------------
// close()
// ---------------------------------------------------------------------------

describe("close", () => {
  it("rejects all pending ops on close", async () => {
    const ws = doMockHandshake(client, getMockWs);

    const h1 = client.sendIntent("A", {});
    const h2 = client.sendIntent("B", {});
    expect(client.pendingCount).toBe(2);

    client.close();

    await expect(h1.promise).rejects.toThrow("Client closed");
    await expect(h2.promise).rejects.toThrow("Client closed");
    expect(client.pendingCount).toBe(0);
    expect(client.connectionState).toBe("disconnected");
  });
});

// ---------------------------------------------------------------------------
// PONG
// ---------------------------------------------------------------------------

describe("pong", () => {
  it("emits pong event", () => {
    const events = collectEvents(client);
    const ws = doMockHandshake(client, getMockWs);

    ws.injectServerMessage({ type: "PONG", ts: 12345 });

    const pongEvent = events.find((e) => e.type === "pong");
    expect(pongEvent).toBeDefined();
    expect(pongEvent!.pongTs).toBe(12345);
  });
});

// ---------------------------------------------------------------------------
// subscribe / unsubscribe
// ---------------------------------------------------------------------------

describe("subscribe", () => {
  it("unsubscribe stops receiving events", () => {
    const events: McpClientEvent[] = [];
    const unsub = client.subscribe((e) => events.push(e));

    client.connect("ws://fake");
    expect(events.length).toBeGreaterThan(0);

    const countBefore = events.length;
    unsub();

    getMockWs().triggerOpen();
    expect(events.length).toBe(countBefore);
  });
});
