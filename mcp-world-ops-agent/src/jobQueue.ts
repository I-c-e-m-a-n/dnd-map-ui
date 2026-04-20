/**
 * Job system: queue, lifecycle, cancellation, concurrency control.
 *
 * Job lifecycle: queued → running → completed | failed | cancelled
 * Per-token movement lock prevents two move jobs on the same token.
 */

import { nanoid } from "nanoid";
import type { AgentConfig } from "./config.js";
import { log } from "./logger.js";
import { m } from "./metrics.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type JobKind =
  | "MOVE_STEPWISE"
  | "PAINT_TERRAIN"
  | "PAINT_FOG"
  | "CREATE_OBSTACLE"
  | "UPDATE_OBSTACLE"
  | "DELETE_OBSTACLE"
  | "PING";

export type JobStatus = "queued" | "running" | "completed" | "failed" | "cancelled";

export interface JobProgress {
  stepsPlanned?: number;
  stepsCompleted?: number;
  currentPos?: { x: number; y: number; z: number };
  targetPos?: { x: number; y: number; z: number };
}

export interface Job {
  id: string;
  kind: JobKind;
  status: JobStatus;
  createdAt: number;
  updatedAt: number;
  progress: JobProgress;
  lastError?: string;
  /** For move jobs: the token being moved. Used for per-token locking. */
  tokenId?: string;
  /** Abort controller for cancellation. */
  abortController: AbortController;
  /** The executor function. Receives (job, signal) or just (signal). */
  executor: ((job: Job, signal: AbortSignal) => Promise<void>) | ((signal: AbortSignal) => Promise<void>);
}

export type JobSummary = Omit<Job, "abortController" | "executor">;

// ---------------------------------------------------------------------------
// JobQueue
// ---------------------------------------------------------------------------

export class JobQueue {
  private jobs: Map<string, Job> = new Map();
  private runningCount = 0;
  private config: AgentConfig;
  /** Tokens currently being moved. Prevents concurrent move jobs on same token. */
  private tokenLocks: Set<string> = new Set();

  constructor(config: AgentConfig) {
    this.config = config;
  }

  // -----------------------------------------------------------------------
  // Create + enqueue
  // -----------------------------------------------------------------------

  enqueue(
    kind: JobKind,
    executor: ((job: Job, signal: AbortSignal) => Promise<void>) | ((signal: AbortSignal) => Promise<void>),
    opts?: { tokenId?: string; progress?: JobProgress }
  ): Job {
    // Per-token lock check for move jobs
    if (kind === "MOVE_STEPWISE" && opts?.tokenId) {
      if (this.tokenLocks.has(opts.tokenId)) {
        throw new Error(`token ${opts.tokenId} already has an active move job`);
      }
    }

    const job: Job = {
      id: `job_${nanoid(12)}`,
      kind,
      status: "queued",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      progress: opts?.progress ?? {},
      tokenId: opts?.tokenId,
      abortController: new AbortController(),
      executor,
    };

    this.jobs.set(job.id, job);
    m.jobsStartedTotal.inc({ kind });
    log.info("job enqueued", { jobId: job.id, kind, tokenId: opts?.tokenId });

    // Try to run immediately
    this.tryRunNext();

    return job;
  }

  // -----------------------------------------------------------------------
  // Cancel
  // -----------------------------------------------------------------------

  cancel(jobId: string): Job | undefined {
    const job = this.jobs.get(jobId);
    if (!job) return undefined;

    if (job.status === "queued" || job.status === "running") {
      job.abortController.abort();
      const wasRunning = job.status === "running";
      job.status = "cancelled";
      job.updatedAt = Date.now();
      m.jobsCompletedTotal.inc({ kind: job.kind, status: "cancelled" });
      log.info("job cancelled", { jobId: job.id, kind: job.kind });

      if (wasRunning) {
        this.runningCount--;
        this.releaseTokenLock(job);
      }

      // Try to run next queued job
      this.tryRunNext();
    }

    return job;
  }

  // -----------------------------------------------------------------------
  // Query
  // -----------------------------------------------------------------------

  getJob(jobId: string): JobSummary | undefined {
    const job = this.jobs.get(jobId);
    if (!job) return undefined;
    return this.summarize(job);
  }

  listJobs(): JobSummary[] {
    return [...this.jobs.values()].map((j) => this.summarize(j));
  }

  get activeCount(): number {
    return this.runningCount;
  }

  isTokenLocked(tokenId: string): boolean {
    return this.tokenLocks.has(tokenId);
  }

  // -----------------------------------------------------------------------
  // Internal: run loop
  // -----------------------------------------------------------------------

  private tryRunNext(): void {
    if (this.runningCount >= this.config.maxConcurrentJobs) return;

    // Find next queued job
    for (const job of this.jobs.values()) {
      if (job.status !== "queued") continue;

      // Per-token lock for move jobs
      if (job.kind === "MOVE_STEPWISE" && job.tokenId) {
        if (this.tokenLocks.has(job.tokenId)) continue;
        this.tokenLocks.add(job.tokenId);
      }

      this.runningCount++;
      job.status = "running";
      job.updatedAt = Date.now();
      log.info("job running", { jobId: job.id, kind: job.kind });

      this.executeJob(job);
      return; // Only start one at a time; executeJob will call tryRunNext on completion
    }
  }

  private async executeJob(job: Job): Promise<void> {
    try {
      // Support both (job, signal) and legacy (signal) executor signatures
      const fn = job.executor as Function;
      if (fn.length >= 2) {
        await (fn as (j: Job, s: AbortSignal) => Promise<void>)(job, job.abortController.signal);
      } else {
        await (fn as (s: AbortSignal) => Promise<void>)(job.abortController.signal);
      }

      if (job.status === "running") {
        job.status = "completed";
        job.updatedAt = Date.now();
        m.jobsCompletedTotal.inc({ kind: job.kind, status: "completed" });
        log.info("job completed", { jobId: job.id, kind: job.kind });
      }
    } catch (err: unknown) {
      if (job.status === "running") {
        const message = err instanceof Error ? err.message : String(err);
        job.status = "failed";
        job.lastError = message;
        job.updatedAt = Date.now();
        m.jobsCompletedTotal.inc({ kind: job.kind, status: "failed" });
        log.error("job failed", { jobId: job.id, kind: job.kind, error: message });
      }
    } finally {
      if (job.status !== "cancelled") {
        // cancelled jobs already decremented
        this.runningCount--;
      }
      this.releaseTokenLock(job);
      this.tryRunNext();
    }
  }

  private releaseTokenLock(job: Job): void {
    if (job.kind === "MOVE_STEPWISE" && job.tokenId) {
      this.tokenLocks.delete(job.tokenId);
    }
  }

  private summarize(job: Job): JobSummary {
    return {
      id: job.id,
      kind: job.kind,
      status: job.status,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      progress: job.progress,
      lastError: job.lastError,
      tokenId: job.tokenId,
    };
  }
}
