/**
 * EffectStore — Server-authoritative effect entity storage.
 *
 * Responsibilities:
 *   - CRUD for Effect entities
 *   - TTL-based expiry via periodic cleanup tick
 *   - Budget enforcement (max active effects)
 *   - Rate limiting per client session
 *   - Snapshot serialization for STATE_SNAPSHOT
 *
 * Design notes:
 *   - Effects with ttlMs === 0 are persistent until manually deleted.
 *   - The TTL cleanup loop runs on a configurable interval (default 500ms).
 *   - Expired effects are collected and returned so the server can broadcast
 *     EFFECT_DELETED events for each one.
 *   - custom_poly shapes are capped at 64 points (enforced by Zod schema).
 */

import { nanoid } from "nanoid";

// ---------------------------------------------------------------------------
// Types (mirrors shared protocol but avoids import dependency for server-only logic)
// ---------------------------------------------------------------------------

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface EffectAnchor {
  type: "world" | "token";
  pos?: Vec3;
  tokenId?: string;
}

export interface EffectShape {
  type: "point" | "line" | "cone" | "sphere" | "box" | "ring" | "cylinder" | "custom_poly";
  radiusCells?: number;
  lengthCells?: number;
  angleDeg?: number;
  heightCells?: number;
  widthCells?: number;
  from?: Vec3;
  to?: Vec3;
  direction?: { dx: number; dy: number };
  points?: { x: number; y: number }[];
}

export interface EffectStyle {
  palette: string;
  intensity: number;
  opacity: number;
  stroke?: number;
  glow?: number;
  additive?: boolean;
  label?: string;
}

export interface EffectTiming {
  createdAtServerMs: number;
  ttlMs: number;
  phase?: "cast" | "travel" | "impact" | "linger";
}

export interface EffectFlags {
  blocksVision?: boolean;
  occludes?: boolean;
}

export interface Effect {
  id: string;
  kind: string;
  ownerId?: string;
  anchor: EffectAnchor;
  shape: EffectShape;
  style: EffectStyle;
  timing: EffectTiming;
  flags?: EffectFlags;
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export interface EffectStoreConfig {
  /** Maximum number of active effects at any time. Default: 200. */
  maxActiveEffects: number;
  /** Maximum TTL in milliseconds. 0 = no cap. Default: 600_000 (10 min). */
  maxTtlMs: number;
  /** Cleanup tick interval in milliseconds. Default: 500. */
  cleanupIntervalMs: number;
  /** Max effect creations per session per second. Default: 10. */
  rateLimit: number;
}

const DEFAULT_CONFIG: EffectStoreConfig = {
  maxActiveEffects: 200,
  maxTtlMs: 600_000,
  cleanupIntervalMs: 500,
  rateLimit: 10,
};

// ---------------------------------------------------------------------------
// Rate limiter (sliding window per session)
// ---------------------------------------------------------------------------

interface RateWindow {
  timestamps: number[];
}

// ---------------------------------------------------------------------------
// EffectStore
// ---------------------------------------------------------------------------

export class EffectStore {
  readonly config: EffectStoreConfig;
  private effects: Map<string, Effect> = new Map();
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;
  private rateLimitWindows: Map<string, RateWindow> = new Map();

  /** Callback invoked when effects expire. Server wires this to broadcast EFFECT_DELETED. */
  onExpired: ((expired: Effect[]) => void) | null = null;

  constructor(config?: Partial<EffectStoreConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  // -----------------------------------------------------------------------
  // Lifecycle
  // -----------------------------------------------------------------------

  /** Start the TTL cleanup loop. */
  start(): void {
    this.stop();
    if (this.config.cleanupIntervalMs > 0) {
      this.cleanupTimer = setInterval(() => this.cleanupExpired(), this.config.cleanupIntervalMs);
    }
  }

  /** Stop the TTL cleanup loop. */
  stop(): void {
    if (this.cleanupTimer !== null) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }

  /** Remove all effects (used for NEW_MAP reset). */
  clear(): void {
    this.effects.clear();
  }

  // -----------------------------------------------------------------------
  // CRUD
  // -----------------------------------------------------------------------

  /**
   * Create an effect. Returns the created Effect or a reject reason string.
   */
  create(
    spec: Omit<Effect, "id" | "timing"> & { ttlMs?: number; phase?: Effect["timing"]["phase"] },
    sessionId?: string
  ): { ok: true; effect: Effect } | { ok: false; reason: string } {
    // Budget check
    if (this.effects.size >= this.config.maxActiveEffects) {
      return { ok: false, reason: "EFFECT_LIMIT_REACHED" };
    }

    // Rate limit check
    if (sessionId && !this.checkRate(sessionId)) {
      return { ok: false, reason: "RATE_LIMITED" };
    }

    // Clamp TTL
    let ttlMs = spec.ttlMs ?? 0;
    if (this.config.maxTtlMs > 0 && ttlMs > 0) {
      ttlMs = Math.min(ttlMs, this.config.maxTtlMs);
    }

    const now = Date.now();
    const effect: Effect = {
      id: nanoid(12),
      kind: spec.kind,
      ownerId: spec.ownerId,
      anchor: { ...spec.anchor },
      shape: { ...spec.shape },
      style: { ...spec.style },
      timing: {
        createdAtServerMs: now,
        ttlMs,
        phase: spec.phase,
      },
      flags: spec.flags ? { ...spec.flags } : undefined,
    };

    this.effects.set(effect.id, effect);
    return { ok: true, effect };
  }

  /**
   * Update an existing effect. Returns the updated Effect or a reject reason.
   */
  update(
    id: string,
    patch: {
      anchor?: EffectAnchor;
      shape?: EffectShape;
      style?: Partial<EffectStyle>;
      ttlMs?: number;
      phase?: Effect["timing"]["phase"];
      flags?: EffectFlags;
    }
  ): { ok: true; effect: Effect } | { ok: false; reason: string } {
    const effect = this.effects.get(id);
    if (!effect) {
      return { ok: false, reason: "EFFECT_NOT_FOUND" };
    }

    if (patch.anchor) effect.anchor = { ...patch.anchor };
    if (patch.shape) effect.shape = { ...patch.shape };
    if (patch.style) effect.style = { ...effect.style, ...patch.style };
    if (patch.ttlMs !== undefined) {
      let ttl = patch.ttlMs;
      if (this.config.maxTtlMs > 0 && ttl > 0) {
        ttl = Math.min(ttl, this.config.maxTtlMs);
      }
      effect.timing.ttlMs = ttl;
    }
    if (patch.phase !== undefined) effect.timing.phase = patch.phase;
    if (patch.flags !== undefined) effect.flags = patch.flags ? { ...patch.flags } : undefined;

    return { ok: true, effect: { ...effect } };
  }

  /**
   * Delete an effect by id. Returns true if found and deleted.
   */
  delete(id: string): boolean {
    return this.effects.delete(id);
  }

  /**
   * Get a single effect by id.
   */
  get(id: string): Effect | undefined {
    return this.effects.get(id);
  }

  /**
   * Get all active effects as an array (for snapshot).
   */
  snapshot(): Effect[] {
    return [...this.effects.values()].map((e) => ({
      ...e,
      anchor: { ...e.anchor },
      shape: { ...e.shape },
      style: { ...e.style },
      timing: { ...e.timing },
      flags: e.flags ? { ...e.flags } : undefined,
    }));
  }

  /**
   * Restore effects from a snapshot (used during server init or testing).
   */
  restore(effects: Effect[]): void {
    this.effects.clear();
    for (const e of effects) {
      this.effects.set(e.id, {
        ...e,
        anchor: { ...e.anchor },
        shape: { ...e.shape },
        style: { ...e.style },
        timing: { ...e.timing },
        flags: e.flags ? { ...e.flags } : undefined,
      });
    }
  }

  get count(): number {
    return this.effects.size;
  }

  // -----------------------------------------------------------------------
  // TTL cleanup
  // -----------------------------------------------------------------------

  /**
   * Scan for expired effects, remove them, and invoke onExpired callback.
   * Returns the list of expired effects (for testing).
   */
  cleanupExpired(): Effect[] {
    const now = Date.now();
    const expired: Effect[] = [];

    for (const [id, effect] of this.effects) {
      if (effect.timing.ttlMs > 0) {
        const expiresAt = effect.timing.createdAtServerMs + effect.timing.ttlMs;
        if (now >= expiresAt) {
          expired.push(effect);
          this.effects.delete(id);
        }
      }
    }

    if (expired.length > 0 && this.onExpired) {
      this.onExpired(expired);
    }

    return expired;
  }

  // -----------------------------------------------------------------------
  // Rate limiting
  // -----------------------------------------------------------------------

  private checkRate(sessionId: string): boolean {
    if (this.config.rateLimit <= 0) return true;

    const now = Date.now();
    let window = this.rateLimitWindows.get(sessionId);
    if (!window) {
      window = { timestamps: [] };
      this.rateLimitWindows.set(sessionId, window);
    }

    // Prune timestamps older than 1 second
    const cutoff = now - 1000;
    window.timestamps = window.timestamps.filter((t) => t > cutoff);

    if (window.timestamps.length >= this.config.rateLimit) {
      return false;
    }

    window.timestamps.push(now);
    return true;
  }

  /** Clear rate limit state for a session (on disconnect). */
  clearSession(sessionId: string): void {
    this.rateLimitWindows.delete(sessionId);
  }
}
