/**
 * Terrain paint job executor.
 * Translates HTTP requests into PAINT_TERRAIN intents via MCP.
 */

import type { McpClient } from "../mcpClient.js";
import { log } from "../logger.js";

export interface TerrainRequest {
  z: number;
  mode: "brush" | "rect" | "fill";
  terrainType: number;
  cells?: { x: number; y: number }[];
  rect?: { x0: number; y0: number; x1: number; y1: number };
  seedCell?: { x: number; y: number };
}

export async function executeTerrainJob(
  req: TerrainRequest,
  mcpClient: McpClient,
  signal: AbortSignal
): Promise<void> {
  if (signal.aborted) throw new Error("job cancelled");

  const payload: Record<string, unknown> = {
    z: req.z,
    mode: req.mode,
    terrainType: req.terrainType,
  };

  if (req.mode === "brush" && req.cells) {
    payload.cells = req.cells;
  } else if (req.mode === "rect" && req.rect) {
    payload.rect = req.rect;
  } else if (req.mode === "fill" && req.seedCell) {
    payload.seedCell = req.seedCell;
  }

  const ack = await mcpClient.sendIntent("PAINT_TERRAIN", payload);
  if (!ack.accepted) {
    throw new Error(`PAINT_TERRAIN rejected: ${ack.reason}`);
  }

  log.info("terrain paint completed", { mode: req.mode, terrainType: req.terrainType });
}
