/**
 * Fog paint job executor.
 * Translates HTTP requests into FOG_PAINT intents via MCP.
 */

import type { McpClient } from "../mcpClient.js";
import { log } from "../logger.js";

export interface FogRequest {
  z: number;
  mode: "brush" | "rect";
  visibility: "reveal" | "hide";
  cells?: { x: number; y: number }[];
  rect?: { x0: number; y0: number; x1: number; y1: number };
}

export async function executeFogJob(
  req: FogRequest,
  mcpClient: McpClient,
  signal: AbortSignal
): Promise<void> {
  if (signal.aborted) throw new Error("job cancelled");

  const payload: Record<string, unknown> = {
    z: req.z,
    mode: req.mode,
    visibility: req.visibility,
  };

  if (req.mode === "brush" && req.cells) {
    payload.cells = req.cells;
  } else if (req.mode === "rect" && req.rect) {
    payload.rect = req.rect;
  }

  const ack = await mcpClient.sendIntent("FOG_PAINT", payload);
  if (!ack.accepted) {
    throw new Error(`FOG_PAINT rejected: ${ack.reason}`);
  }

  log.info("fog paint completed", { mode: req.mode, visibility: req.visibility });
}
