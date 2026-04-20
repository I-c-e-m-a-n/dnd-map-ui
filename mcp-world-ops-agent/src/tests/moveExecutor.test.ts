/**
 * Move executor tests using a mock MCP client.
 * Verifies step-by-step intent dispatch, replan on rejection, and cancellation.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { executeMoveJob, DEFAULT_MOVE_OPTIONS, type MoveOptions } from "../jobs/moveStepwise.js";
import { StateMirror } from "../stateMirror.js";
import type { Job } from "../jobQueue.js";
import type { S2C_Ack } from "@dnd-map/shared";

// ---------------------------------------------------------------------------
// Mock MCP Client
// ---------------------------------------------------------------------------

interface MockIntent {
  intentType: string;
  payload: Record<string, unknown>;
}

class MockMcpClient {
  sentIntents: MockIntent[] = [];
  /** Queue of ACK responses. If empty, defaults to accepted:true. */
  ackQueue: S2C_Ack[] = [];
  /** If set, sendIntent will throw this error. */
  throwOnSend: Error | null = null;

  async sendIntent(intentType: string, payload: Record<string, unknown>): Promise<S2C_Ack> {
    if (this.throwOnSend) throw this.throwOnSend;

    this.sentIntents.push({ intentType, payload });

    const ack = this.ackQueue.shift();
    if (ack) return ack;

    return { type: "ACK", opId: `mock-${this.sentIntents.length}`, accepted: true };
  }

  get connected(): boolean {
    return true;
  }

  get inflightCount(): number {
    return 0;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeJob(): Job {
  return {
    id: "test-job",
    kind: "MOVE_STEPWISE",
    status: "running",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    progress: {},
    tokenId: "tok1",
    abortController: new AbortController(),
    executor: async () => {},
  };
}

function makeOptions(overrides?: Partial<MoveOptions>): MoveOptions {
  return {
    ...DEFAULT_MOVE_OPTIONS,
    maxStepsPerSecond: 1000, // No rate limit for tests
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

let mirror: StateMirror;
let client: MockMcpClient;

beforeEach(() => {
  mirror = new StateMirror();
  mirror.meta = { w: 20, h: 20, d: 3 };
  client = new MockMcpClient();
});

describe("executeMoveJob", () => {
  it("moves token step-by-step to target", async () => {
    mirror.tokens.set("tok1", {
      id: "tok1", name: "Hero", color: "#f00", fly: false,
      pos: { x: 0, y: 0, z: 0 },
    });

    const job = makeJob();

    // Simulate mirror updates after each intent
    const origSend = client.sendIntent.bind(client);
    client.sendIntent = async (intentType: string, payload: Record<string, unknown>) => {
      const ack = await origSend(intentType, payload);
      // Simulate server moving the token
      const dir = payload.dir as { dx: number; dy: number; dz: number };
      const token = mirror.tokens.get("tok1")!;
      token.pos = {
        x: token.pos.x + dir.dx,
        y: token.pos.y + dir.dy,
        z: token.pos.z + dir.dz,
      };
      return ack;
    };

    await executeMoveJob(
      job, "tok1", { x: 3, y: 0, z: 0 },
      makeOptions(), client as any, mirror, job.abortController.signal
    );

    // Should have sent 3 intents (one per step)
    expect(client.sentIntents.length).toBe(3);
    // Token should be at target
    expect(mirror.tokens.get("tok1")!.pos).toEqual({ x: 3, y: 0, z: 0 });
    // All intents should be MOVE_TOKEN_DIR
    for (const intent of client.sentIntents) {
      expect(intent.intentType).toBe("MOVE_TOKEN_DIR");
      expect(intent.payload.cause).toBe("text");
    }
  });

  it("throws when token not found", async () => {
    const job = makeJob();

    await expect(
      executeMoveJob(
        job, "tok1", { x: 3, y: 0, z: 0 },
        makeOptions(), client as any, mirror, job.abortController.signal
      )
    ).rejects.toThrow("token tok1 not found");
  });

  it("throws when target is occupied and stopIfTargetOccupied=true", async () => {
    mirror.tokens.set("tok1", {
      id: "tok1", name: "A", color: "#f00", fly: false,
      pos: { x: 0, y: 0, z: 0 },
    });
    mirror.tokens.set("tok2", {
      id: "tok2", name: "B", color: "#0f0", fly: false,
      pos: { x: 3, y: 0, z: 0 },
    });
    // Rebuild occupied cache
    (mirror as any)._occupiedCells = new Map();
    (mirror as any)._occupiedCells.set("0,0,0", "tok1");
    (mirror as any)._occupiedCells.set("3,0,0", "tok2");

    const job = makeJob();

    await expect(
      executeMoveJob(
        job, "tok1", { x: 3, y: 0, z: 0 },
        makeOptions({ stopIfTargetOccupied: true }),
        client as any, mirror, job.abortController.signal
      )
    ).rejects.toThrow("target cell is occupied");
  });

  it("replans on rejection when replanOnReject=true", async () => {
    mirror.tokens.set("tok1", {
      id: "tok1", name: "A", color: "#f00", fly: false,
      pos: { x: 0, y: 0, z: 0 },
    });

    // First step will be rejected, rest accepted
    client.ackQueue.push(
      { type: "ACK", opId: "r1", accepted: false, reason: "MOVE_BLOCKED" as any },
    );

    const job = makeJob();

    const origSend = client.sendIntent.bind(client);
    let callCount = 0;
    client.sendIntent = async (intentType: string, payload: Record<string, unknown>) => {
      const ack = await origSend(intentType, payload);
      callCount++;
      if (ack.accepted) {
        const dir = payload.dir as { dx: number; dy: number; dz: number };
        const token = mirror.tokens.get("tok1")!;
        token.pos = {
          x: token.pos.x + dir.dx,
          y: token.pos.y + dir.dy,
          z: token.pos.z + dir.dz,
        };
      }
      return ack;
    };

    await executeMoveJob(
      job, "tok1", { x: 2, y: 0, z: 0 },
      makeOptions({ replanOnReject: true }),
      client as any, mirror, job.abortController.signal
    );

    // Should have sent at least 3 intents (1 rejected + 2 accepted after replan)
    expect(client.sentIntents.length).toBeGreaterThanOrEqual(3);
    expect(mirror.tokens.get("tok1")!.pos).toEqual({ x: 2, y: 0, z: 0 });
  });

  it("fails on rejection when replanOnReject=false", async () => {
    mirror.tokens.set("tok1", {
      id: "tok1", name: "A", color: "#f00", fly: false,
      pos: { x: 0, y: 0, z: 0 },
    });

    client.ackQueue.push(
      { type: "ACK", opId: "r1", accepted: false, reason: "MOVE_BLOCKED" as any },
    );

    const job = makeJob();

    await expect(
      executeMoveJob(
        job, "tok1", { x: 3, y: 0, z: 0 },
        makeOptions({ replanOnReject: false }),
        client as any, mirror, job.abortController.signal
      )
    ).rejects.toThrow("move rejected: MOVE_BLOCKED");
  });

  it("cancellation stops mid-path", async () => {
    mirror.tokens.set("tok1", {
      id: "tok1", name: "A", color: "#f00", fly: false,
      pos: { x: 0, y: 0, z: 0 },
    });

    const job = makeJob();
    let stepCount = 0;

    const origSend = client.sendIntent.bind(client);
    client.sendIntent = async (intentType: string, payload: Record<string, unknown>) => {
      const ack = await origSend(intentType, payload);
      stepCount++;
      const dir = payload.dir as { dx: number; dy: number; dz: number };
      const token = mirror.tokens.get("tok1")!;
      token.pos = {
        x: token.pos.x + dir.dx,
        y: token.pos.y + dir.dy,
        z: token.pos.z + dir.dz,
      };
      // Cancel after 2 steps
      if (stepCount >= 2) {
        job.abortController.abort();
      }
      return ack;
    };

    await expect(
      executeMoveJob(
        job, "tok1", { x: 10, y: 0, z: 0 },
        makeOptions(),
        client as any, mirror, job.abortController.signal
      )
    ).rejects.toThrow("job cancelled");

    expect(stepCount).toBe(2);
  });

  it("maxTotalSteps cap is enforced", async () => {
    mirror.tokens.set("tok1", {
      id: "tok1", name: "A", color: "#f00", fly: false,
      pos: { x: 0, y: 0, z: 0 },
    });

    const job = makeJob();

    const origSend = client.sendIntent.bind(client);
    client.sendIntent = async (intentType: string, payload: Record<string, unknown>) => {
      const ack = await origSend(intentType, payload);
      const dir = payload.dir as { dx: number; dy: number; dz: number };
      const token = mirror.tokens.get("tok1")!;
      token.pos = {
        x: token.pos.x + dir.dx,
        y: token.pos.y + dir.dy,
        z: token.pos.z + dir.dz,
      };
      return ack;
    };

    // Target is 5 steps away; planner can find the full path but executor
    // will stop after 3 steps due to maxTotalSteps cap.
    await expect(
      executeMoveJob(
        job, "tok1", { x: 5, y: 0, z: 0 },
        makeOptions({ maxTotalSteps: 3 }),
        client as any, mirror, job.abortController.signal
      )
    ).rejects.toThrow("max total steps");

    expect(client.sentIntents.length).toBe(3);
  });

  it("completes immediately when already at target", async () => {
    mirror.tokens.set("tok1", {
      id: "tok1", name: "A", color: "#f00", fly: false,
      pos: { x: 5, y: 5, z: 0 },
    });

    const job = makeJob();

    await executeMoveJob(
      job, "tok1", { x: 5, y: 5, z: 0 },
      makeOptions(), client as any, mirror, job.abortController.signal
    );

    expect(client.sentIntents.length).toBe(0);
  });
});
