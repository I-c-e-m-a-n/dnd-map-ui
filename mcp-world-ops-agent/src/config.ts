/**
 * Agent configuration — all tunables in one place.
 * Reads from environment variables with sensible defaults.
 */

export interface AgentConfig {
  /** WebSocket URL of the MCP map server. */
  mcpServerUrl: string;
  /** HTTP port for the agent control API. */
  httpPort: number;
  /** Client ID sent in HELLO handshake. */
  clientId: string;

  // --- Backpressure / budgets ---
  /** Max in-flight MCP intents before rejecting new ones. */
  maxInflightIntents: number;
  /** Max concurrent jobs running at once. */
  maxConcurrentJobs: number;
  /** Default max steps for a single move job. */
  defaultMaxMoveSteps: number;
  /** Default job wall-clock timeout in ms. */
  defaultJobTimeoutMs: number;
  /** Default max steps per second for movement. */
  defaultMaxStepsPerSecond: number;
  /** Max terrain fill cells (mirrors server budget). */
  maxTerrainFillCells: number;
  /** Max obstacle dimension per axis. */
  maxObstacleDimension: number;

  // --- Reconnect ---
  /** Initial reconnect delay in ms. */
  reconnectBaseMs: number;
  /** Max reconnect delay in ms. */
  reconnectMaxMs: number;

  // --- Heartbeat ---
  /** Heartbeat interval in ms. */
  heartbeatIntervalMs: number;
  /** Heartbeat timeout (no PONG) in ms. */
  heartbeatTimeoutMs: number;

  // --- Intent timeout ---
  /** How long to wait for an ACK before timing out an intent, in ms. */
  intentTimeoutMs: number;
}

function envInt(key: string, fallback: number): number {
  const v = process.env[key];
  if (v === undefined) return fallback;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}

function envStr(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

export function loadConfig(): AgentConfig {
  return {
    mcpServerUrl: envStr("MCP_SERVER_URL", "ws://localhost:9090"),
    httpPort: envInt("AGENT_HTTP_PORT", 9100),
    clientId: envStr("AGENT_CLIENT_ID", "world-ops-agent"),

    maxInflightIntents: envInt("MAX_INFLIGHT_INTENTS", 32),
    maxConcurrentJobs: envInt("MAX_CONCURRENT_JOBS", 2),
    defaultMaxMoveSteps: envInt("DEFAULT_MAX_MOVE_STEPS", 500),
    defaultJobTimeoutMs: envInt("DEFAULT_JOB_TIMEOUT_MS", 60_000),
    defaultMaxStepsPerSecond: envInt("DEFAULT_MAX_STEPS_PER_SEC", 10),
    maxTerrainFillCells: envInt("MAX_TERRAIN_FILL_CELLS", 20_000),
    maxObstacleDimension: envInt("MAX_OBSTACLE_DIMENSION", 50),

    reconnectBaseMs: envInt("RECONNECT_BASE_MS", 500),
    reconnectMaxMs: envInt("RECONNECT_MAX_MS", 30_000),

    heartbeatIntervalMs: envInt("HEARTBEAT_INTERVAL_MS", 10_000),
    heartbeatTimeoutMs: envInt("HEARTBEAT_TIMEOUT_MS", 25_000),

    intentTimeoutMs: envInt("INTENT_TIMEOUT_MS", 5_000),
  };
}
