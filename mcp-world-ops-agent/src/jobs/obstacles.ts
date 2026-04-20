/**
 * Obstacle CRUD job executors.
 * Translates HTTP requests into CREATE/UPDATE/DELETE_OBSTACLE intents via MCP.
 */

import type { McpClient } from "../mcpClient.js";
import { log } from "../logger.js";

export interface CreateObstacleRequest {
  action: "create";
  pos: { x: number; y: number; z: number };
  size: { w: number; h: number; d: number };
  kind: string;
}

export interface UpdateObstacleRequest {
  action: "update";
  id: string;
  pos?: { x: number; y: number; z: number };
  size?: { w: number; h: number; d: number };
  kind?: string;
}

export interface DeleteObstacleRequest {
  action: "delete";
  id: string;
}

export type ObstacleRequest = CreateObstacleRequest | UpdateObstacleRequest | DeleteObstacleRequest;

export async function executeObstacleJob(
  req: ObstacleRequest,
  mcpClient: McpClient,
  signal: AbortSignal
): Promise<void> {
  if (signal.aborted) throw new Error("job cancelled");

  let intentType: string;
  let payload: Record<string, unknown>;

  switch (req.action) {
    case "create":
      intentType = "CREATE_OBSTACLE";
      payload = { pos: req.pos, size: req.size, kind: req.kind };
      break;
    case "update":
      intentType = "UPDATE_OBSTACLE";
      payload = { id: req.id };
      if (req.pos) payload.pos = req.pos;
      if (req.size) payload.size = req.size;
      if (req.kind) payload.kind = req.kind;
      break;
    case "delete":
      intentType = "DELETE_OBSTACLE";
      payload = { id: req.id };
      break;
  }

  const ack = await mcpClient.sendIntent(intentType, payload);
  if (!ack.accepted) {
    throw new Error(`${intentType} rejected: ${ack.reason}`);
  }

  log.info("obstacle operation completed", { action: req.action, intentType });
}
