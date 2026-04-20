import { describe, it, expect, beforeEach } from "vitest";
import { JobQueue } from "../jobQueue.js";
import type { AgentConfig } from "../config.js";

const TEST_CONFIG: AgentConfig = {
  mcpServerUrl: "ws://localhost:9090",
  httpPort: 9100,
  clientId: "test",
  maxInflightIntents: 32,
  maxConcurrentJobs: 2,
  defaultMaxMoveSteps: 500,
  defaultJobTimeoutMs: 60_000,
  defaultMaxStepsPerSecond: 10,
  maxTerrainFillCells: 20_000,
  maxObstacleDimension: 50,
  reconnectBaseMs: 500,
  reconnectMaxMs: 30_000,
  heartbeatIntervalMs: 10_000,
  heartbeatTimeoutMs: 25_000,
  intentTimeoutMs: 5_000,
};

let queue: JobQueue;

beforeEach(() => {
  queue = new JobQueue(TEST_CONFIG);
});

describe("JobQueue", () => {
  it("enqueues and runs a job", async () => {
    let ran = false;
    const job = queue.enqueue("PING", async () => {
      ran = true;
    });

    // Job may transition to running synchronously since concurrent slot is open
    expect(["queued", "running"]).toContain(job.status);
    // Wait for async execution
    await new Promise((r) => setTimeout(r, 50));
    expect(ran).toBe(true);

    const summary = queue.getJob(job.id);
    expect(summary?.status).toBe("completed");
  });

  it("lists all jobs", async () => {
    queue.enqueue("PING", async () => {});
    queue.enqueue("PAINT_TERRAIN", async () => {});

    await new Promise((r) => setTimeout(r, 50));

    const jobs = queue.listJobs();
    expect(jobs.length).toBe(2);
  });

  it("cancels a queued job", () => {
    // Fill up concurrent slots
    queue.enqueue("PING", () => new Promise<void>(() => {})); // never resolves
    queue.enqueue("PING", () => new Promise<void>(() => {})); // never resolves

    // This one should be queued since max concurrent = 2
    const job3 = queue.enqueue("PING", async () => {});
    expect(job3.status).toBe("queued");

    const cancelled = queue.cancel(job3.id);
    expect(cancelled?.status).toBe("cancelled");
  });

  it("cancels a running job via AbortSignal", async () => {
    let aborted = false;
    const job = queue.enqueue("PING", async (signal: AbortSignal) => {
      await new Promise((resolve) => {
        const check = setInterval(() => {
          if (signal.aborted) {
            clearInterval(check);
            aborted = true;
            resolve(undefined);
          }
        }, 10);
      });
    });

    await new Promise((r) => setTimeout(r, 30));
    expect(job.status).toBe("running");

    queue.cancel(job.id);
    await new Promise((r) => setTimeout(r, 50));
    expect(aborted).toBe(true);
  });

  it("respects max concurrent jobs", async () => {
    const order: string[] = [];

    queue.enqueue("PING", async () => {
      order.push("a-start");
      await new Promise((r) => setTimeout(r, 100));
      order.push("a-end");
    });

    queue.enqueue("PING", async () => {
      order.push("b-start");
      await new Promise((r) => setTimeout(r, 100));
      order.push("b-end");
    });

    queue.enqueue("PING", async () => {
      order.push("c-start");
      await new Promise((r) => setTimeout(r, 10));
      order.push("c-end");
    });

    // a and b should start immediately, c should wait
    await new Promise((r) => setTimeout(r, 50));
    expect(order).toContain("a-start");
    expect(order).toContain("b-start");
    expect(order).not.toContain("c-start");

    // After a and b finish, c should run
    await new Promise((r) => setTimeout(r, 200));
    expect(order).toContain("c-start");
    expect(order).toContain("c-end");
  });

  it("enforces per-token lock for MOVE_STEPWISE", () => {
    queue.enqueue(
      "MOVE_STEPWISE",
      () => new Promise<void>(() => {}),
      { tokenId: "tok_1" }
    );

    expect(() => {
      queue.enqueue(
        "MOVE_STEPWISE",
        async () => {},
        { tokenId: "tok_1" }
      );
    }).toThrow("already has an active move job");
  });

  it("releases token lock after job completes", async () => {
    queue.enqueue(
      "MOVE_STEPWISE",
      async () => {},
      { tokenId: "tok_2" }
    );

    await new Promise((r) => setTimeout(r, 50));

    // Should NOT throw now
    const job2 = queue.enqueue(
      "MOVE_STEPWISE",
      async () => {},
      { tokenId: "tok_2" }
    );
    expect(job2).toBeTruthy();
  });

  it("marks failed job with lastError", async () => {
    const job = queue.enqueue("PING", async () => {
      throw new Error("boom");
    });

    await new Promise((r) => setTimeout(r, 50));

    const summary = queue.getJob(job.id);
    expect(summary?.status).toBe("failed");
    expect(summary?.lastError).toBe("boom");
  });

  it("returns undefined for unknown job", () => {
    expect(queue.getJob("nonexistent")).toBeUndefined();
  });

  it("cancel returns undefined for unknown job", () => {
    expect(queue.cancel("nonexistent")).toBeUndefined();
  });
});
