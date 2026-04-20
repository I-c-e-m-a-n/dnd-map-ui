/**
 * Ping job executor.
 * Translates HTTP requests into PING_CELL intents via MCP.
 */

import type { McpClient } from "../mcpClient.js";
import { log } from "../logger.js";

export interface PingRequest {
  at: { x: number; y: number; z: number };
  style?: "default" | "danger" | "info";
}

export async function executePingJob(
  req: PingRequest,
  mcpClient: McpClient,
  signal: AbortSignal
): Promise<void> {
  if (signal.aborted) throw new Error("job cancelled");

  const ack = await mcpClient.sendIntent("PING_CELL", {
    cell: req.at,
    style: req.style ?? "default",
  });

  if (!ack.accepted) {
    throw new Error(`PING_CELL rejected: ${ack.reason}`);
  }

  log.info("ping sent", { at: req.at, style: req.style ?? "default" });
}
