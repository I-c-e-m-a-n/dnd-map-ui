/**
 * Stepwise movement engine.
 *
 * BFS path planner + step executor that issues sequential MOVE_TOKEN_DIR
 * intents through MCP, awaiting ACK for each step.
 *
 * Features:
 * - BFS on 6-neighbor grid (±x, ±y, ±z if fly)
 * - Respects blockedCells and occupiedCells at planning time
 * - Rate-limited steps (maxStepsPerSecond)
 * - Replan on rejection (if enabled)
 * - Cancellation via AbortSignal
 * - Hard caps: maxTotalSteps, timeoutMs
 */

import type { Vec3 } from "@dnd-map/shared";
import type { McpClient } from "../mcpClient.js";
import type { StateMirror } from "../stateMirror.js";
import type { Job } from "../jobQueue.js";
import { log } from "../logger.js";
import { m } from "../metrics.js";

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export interface MoveOptions {
  jumpHeight: number;
  allowJump: boolean;
  maxStepsPerSecond: number;
  replanOnReject: boolean;
  stopIfTargetOccupied: boolean;
  maxTotalSteps: number;
  timeoutMs: number;
}

export const DEFAULT_MOVE_OPTIONS: MoveOptions = {
  jumpHeight: 0,
  allowJump: false,
  maxStepsPerSecond: 10,
  replanOnReject: true,
  stopIfTargetOccupied: true,
  maxTotalSteps: 500,
  timeoutMs: 60_000,
};

// ---------------------------------------------------------------------------
// BFS Planner
// ---------------------------------------------------------------------------

interface PlanNode {
  x: number;
  y: number;
  z: number;
  parent: PlanNode | null;
}

/** 6-neighbor directions: ±x, ±y, ±z */
const DIRS_6: { dx: number; dy: number; dz: number }[] = [
  { dx: 1, dy: 0, dz: 0 },
  { dx: -1, dy: 0, dz: 0 },
  { dx: 0, dy: 1, dz: 0 },
  { dx: 0, dy: -1, dz: 0 },
  { dx: 0, dy: 0, dz: 1 },
  { dx: 0, dy: 0, dz: -1 },
];

/** 4-neighbor directions: ±x, ±y (no z movement) */
const DIRS_4: { dx: number; dy: number; dz: number }[] = [
  { dx: 1, dy: 0, dz: 0 },
  { dx: -1, dy: 0, dz: 0 },
  { dx: 0, dy: 1, dz: 0 },
  { dx: 0, dy: -1, dz: 0 },
];

/**
 * BFS path planner. Returns array of Vec3 positions from start to target
 * (inclusive of target, exclusive of start), or null if no path found.
 */
export function planPath(
  start: Vec3,
  target: Vec3,
  mirror: StateMirror,
  tokenId: string,
  canFly: boolean,
  maxSteps: number
): Vec3[] | null {
  if (start.x === target.x && start.y === target.y && start.z === target.z) {
    return []; // Already there
  }

  const dirs = canFly && start.z !== target.z ? DIRS_6 : DIRS_4;
  const visited = new Set<string>();
  const startKey = `${start.x},${start.y},${start.z}`;
  visited.add(startKey);

  const queue: PlanNode[] = [{ x: start.x, y: start.y, z: start.z, parent: null }];

  while (queue.length > 0) {
    const node = queue.shift()!;

    for (const d of dirs) {
      const nx = node.x + d.dx;
      const ny = node.y + d.dy;
      const nz = node.z + d.dz;
      const key = `${nx},${ny},${nz}`;

      if (visited.has(key)) continue;
      visited.add(key);

      if (!mirror.inBounds(nx, ny, nz)) continue;
      if (mirror.isBlocked(nx, ny, nz)) continue;
      if (mirror.isOccupied(nx, ny, nz, tokenId)) continue;

      const child: PlanNode = { x: nx, y: ny, z: nz, parent: node };

      // Check if target reached
      if (nx === target.x && ny === target.y && nz === target.z) {
        return reconstructPath(child);
      }

      // Budget check: don't explore beyond maxSteps depth
      const pathLen = pathLength(child);
      if (pathLen < maxSteps) {
        queue.push(child);
      }
    }
  }

  return null; // No path found
}

function reconstructPath(node: PlanNode): Vec3[] {
  const path: Vec3[] = [];
  let current: PlanNode | null = node;
  while (current && current.parent !== null) {
    path.unshift({ x: current.x, y: current.y, z: current.z });
    current = current.parent;
  }
  return path;
}

function pathLength(node: PlanNode): number {
  let len = 0;
  let cur: PlanNode | null = node;
  while (cur && cur.parent !== null) {
    len++;
    cur = cur.parent;
  }
  return len;
}

// ---------------------------------------------------------------------------
// Step Executor
// ---------------------------------------------------------------------------

/**
 * Execute a stepwise move job.
 * Issues sequential MOVE_TOKEN_DIR intents through MCP.
 */
export async function executeMoveJob(
  job: Job,
  tokenId: string,
  target: Vec3,
  options: MoveOptions,
  mcpClient: McpClient,
  mirror: StateMirror,
  signal: AbortSignal
): Promise<void> {
  const startTime = Date.now();
  let totalSteps = 0;
  const stepIntervalMs = 1000 / options.maxStepsPerSecond;

  job.progress.targetPos = { ...target };

  // Check if target is occupied
  if (options.stopIfTargetOccupied && mirror.isOccupied(target.x, target.y, target.z, tokenId)) {
    throw new Error("target cell is occupied");
  }

  // Main movement loop with replanning
  while (!signal.aborted) {
    // Timeout check
    if (Date.now() - startTime > options.timeoutMs) {
      throw new Error("move job timeout exceeded");
    }

    // Get current authoritative position
    const token = mirror.getToken(tokenId);
    if (!token) {
      throw new Error(`token ${tokenId} not found in mirror`);
    }

    const currentPos = token.pos;
    job.progress.currentPos = { ...currentPos };

    // Check if already at target
    if (currentPos.x === target.x && currentPos.y === target.y && currentPos.z === target.z) {
      log.info("move: reached target", { jobId: job.id, tokenId, target });
      return;
    }

    // Plan path
    const canFly = token.fly;
    // Planner uses generous exploration budget; maxTotalSteps is enforced in the step loop
    const planBudget = Math.max(options.maxTotalSteps - totalSteps, 1) * 10;
    const path = planPath(currentPos, target, mirror, tokenId, canFly, Math.min(planBudget, 10_000));

    if (!path) {
      throw new Error("no path found to target");
    }

    if (path.length === 0) {
      return; // Already at target
    }

    job.progress.stepsPlanned = path.length;
    job.progress.stepsCompleted = totalSteps;

    // Execute path step by step
    for (let i = 0; i < path.length; i++) {
      if (signal.aborted) {
        throw new Error("job cancelled");
      }

      // Timeout check
      if (Date.now() - startTime > options.timeoutMs) {
        throw new Error("move job timeout exceeded");
      }

      // Max steps check
      if (totalSteps >= options.maxTotalSteps) {
        throw new Error(`max total steps (${options.maxTotalSteps}) exceeded`);
      }

      const nextPos = path[i];
      const token2 = mirror.getToken(tokenId);
      if (!token2) {
        throw new Error(`token ${tokenId} disappeared from mirror`);
      }

      const dx = nextPos.x - token2.pos.x;
      const dy = nextPos.y - token2.pos.y;
      const dz = nextPos.z - token2.pos.z;

      // Validate direction is single-step Manhattan
      if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) !== 1) {
        log.warn("move: path step is not single-cell Manhattan, replanning", {
          jobId: job.id,
          from: token2.pos,
          to: nextPos,
        });
        break; // Break inner loop to trigger replan
      }

      const stepStart = Date.now();

      // Send MOVE_TOKEN_DIR intent
      const payload: Record<string, unknown> = {
        id: tokenId,
        dir: { dx, dy, dz },
        cause: "text", // agent-initiated movement
      };
      if (options.allowJump && options.jumpHeight > 0) {
        payload.jumpHeight = options.jumpHeight;
      }

      try {
        const ack = await mcpClient.sendIntent("MOVE_TOKEN_DIR", payload);

        const stepLatency = Date.now() - stepStart;
        m.moveStepsTotal.inc({ jobId: job.id });
        m.moveStepLatencyMs.observe({}, stepLatency);
        totalSteps++;
        job.progress.stepsCompleted = totalSteps;

        if (!ack.accepted) {
          log.warn("move: step rejected", {
            jobId: job.id,
            step: totalSteps,
            reason: ack.reason,
            from: token2.pos,
            dir: { dx, dy, dz },
          });

          if (options.replanOnReject) {
            // Wait a tick for mirror to update from server patches
            await sleep(50);
            break; // Break inner loop to trigger replan
          } else {
            throw new Error(`move rejected: ${ack.reason}`);
          }
        }

        // Wait for mirror to update with the new position
        await sleep(Math.max(10, stepIntervalMs - (Date.now() - stepStart)));

        job.progress.currentPos = { ...nextPos };

      } catch (err: unknown) {
        if (signal.aborted) throw new Error("job cancelled");
        const message = err instanceof Error ? err.message : String(err);

        if (options.replanOnReject && !message.includes("timeout")) {
          log.warn("move: step error, replanning", { jobId: job.id, error: message });
          await sleep(100);
          break; // Replan
        }
        throw err;
      }
    }

    // If we completed the entire path without break, check if at target
    const finalToken = mirror.getToken(tokenId);
    if (finalToken && finalToken.pos.x === target.x && finalToken.pos.y === target.y && finalToken.pos.z === target.z) {
      log.info("move: reached target", { jobId: job.id, tokenId, target });
      return;
    }

    // Otherwise, the inner loop broke out (replan). Continue outer loop.
    log.info("move: replanning", { jobId: job.id, totalSteps });
  }

  if (signal.aborted) {
    throw new Error("job cancelled");
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
