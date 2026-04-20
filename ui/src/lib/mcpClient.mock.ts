/**
 * Mock WebSocket and helpers for testing McpClient without a real server.
 *
 * Usage:
 *   const { client, mockWs } = createMockMcpClient();
 *   client.connect("ws://fake");
 *   mockWs.triggerOpen();
 *   // Assert HELLO was sent
 *   expect(mockWs.sent[0]).toContain('"HELLO"');
 *   // Inject WELCOME
 *   mockWs.injectServerMessage({ type: "WELCOME", seq: 0, sessionId: "s1", protocolVersion: "mcp-map/1", serverTime: Date.now() });
 */

import { McpClient, type McpClientConfig } from "./mcpClient.js";
import type { ServerEventEnvelope } from "@dnd-map/shared";

// ---------------------------------------------------------------------------
// Mock WebSocket
// ---------------------------------------------------------------------------

export class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  readyState = MockWebSocket.CONNECTING;
  sent: string[] = [];

  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;

  constructor(public url: string) {
    // Capture instance for test access
    MockWebSocket._lastInstance = this;
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(_code?: number, _reason?: string): void {
    this.readyState = MockWebSocket.CLOSED;
    if (this.onclose) {
      this.onclose(new CloseEvent("close"));
    }
  }

  // -----------------------------------------------------------------------
  // Test control methods
  // -----------------------------------------------------------------------

  triggerOpen(): void {
    this.readyState = MockWebSocket.OPEN;
    if (this.onopen) {
      this.onopen(new Event("open"));
    }
  }

  triggerError(): void {
    if (this.onerror) {
      this.onerror(new Event("error"));
    }
  }

  triggerClose(): void {
    this.readyState = MockWebSocket.CLOSED;
    if (this.onclose) {
      this.onclose(new CloseEvent("close"));
    }
  }

  injectServerMessage(msg: ServerEventEnvelope): void {
    if (this.onmessage) {
      this.onmessage(new MessageEvent("message", { data: JSON.stringify(msg) }));
    }
  }

  // -----------------------------------------------------------------------
  // Static accessor for test to get the last created instance
  // -----------------------------------------------------------------------

  static _lastInstance: MockWebSocket | null = null;

  static getLastInstance(): MockWebSocket {
    if (!MockWebSocket._lastInstance) {
      throw new Error("No MockWebSocket instance created");
    }
    return MockWebSocket._lastInstance;
  }

  static reset(): void {
    MockWebSocket._lastInstance = null;
  }
}

// ---------------------------------------------------------------------------
// Factory: creates McpClient wired to MockWebSocket
// ---------------------------------------------------------------------------

export interface MockMcpClientResult {
  client: McpClient;
  /** Returns the most recently created MockWebSocket instance. */
  getMockWs: () => MockWebSocket;
}

export function createMockMcpClient(
  config?: Partial<McpClientConfig>
): MockMcpClientResult {
  // Replace global WebSocket with mock
  const origWs = globalThis.WebSocket;
  (globalThis as any).WebSocket = MockWebSocket as any;

  const client = new McpClient({
    clientId: "test-client",
    heartbeatMs: 0, // Disable heartbeat in tests
    opTimeoutMs: 500, // Fast timeout for tests
    reconnectBaseMs: 10, // Fast reconnect for tests
    reconnectMaxMs: 100,
    ...config,
  });

  const getMockWs = () => MockWebSocket.getLastInstance();

  // Restore original WebSocket on cleanup is the caller's responsibility
  // (or use afterEach in tests)

  return { client, getMockWs };
}

/**
 * Perform the full HELLO → WELCOME → STATE_SNAPSHOT handshake.
 * Returns the MockWebSocket after the client is connected with seq baseline.
 */
export function doMockHandshake(
  client: McpClient,
  getMockWs: () => MockWebSocket,
  opts?: { seq?: number }
): MockWebSocket {
  client.connect("ws://fake");
  const ws = getMockWs();
  ws.triggerOpen();

  // Inject WELCOME
  ws.injectServerMessage({
    type: "WELCOME",
    seq: 0,
    sessionId: "test-session",
    protocolVersion: "mcp-map/1",
    serverTime: Date.now(),
  });

  // Inject STATE_SNAPSHOT
  ws.injectServerMessage({
    type: "STATE_SNAPSHOT",
    seq: opts?.seq ?? 1,
    state: {
      id: "s1",
      name: "Test",
      grid: { cellPx: 70, cols: 10, rows: 10, color: "#2a2a2a" },
      tokens: [],
      walls: [],
      fog: { mode: "hidden", revealedRects: [] },
      bgColor: "#1a1a2e",
      version: 0,
    },
  });

  return ws;
}
