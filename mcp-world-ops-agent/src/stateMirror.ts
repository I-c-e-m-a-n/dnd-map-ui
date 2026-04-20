/**
 * Authoritative state mirror.
 *
 * Maintains a read-only mirror of the MCP server's world state,
 * updated ONLY from MCP events (STATE_SNAPSHOT, PATCH, domain events).
 * Provides derived caches for planning: occupiedCells, blockedCells.
 */

import type { ServerEventEnvelope, Vec3, Obstacle } from "@dnd-map/shared";
import { log } from "./logger.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface MapMeta {
  w: number;
  h: number;
  d: number;
}

export interface MirrorToken {
  id: string;
  name: string;
  color: string;
  fly: boolean;
  pos: Vec3;
}

export interface MirrorObstacle {
  id: string;
  pos: Vec3;
  size: { w: number; h: number; d: number };
  kind: string;
}

// ---------------------------------------------------------------------------
// StateMirror
// ---------------------------------------------------------------------------

export class StateMirror {
  meta: MapMeta = { w: 0, h: 0, d: 0 };
  tokens: Map<string, MirrorToken> = new Map();
  obstacles: Map<string, MirrorObstacle> = new Map();
  blocked: Set<string> = new Set();

  /** Derived: cells occupied by tokens. Rebuilt on token changes. */
  private _occupiedCells: Map<string, string> = new Map(); // cellKey -> tokenId
  /** Derived: cells blocked by obstacles. Rebuilt on obstacle changes. */
  private _blockedCells: Set<string> = new Set();

  // -----------------------------------------------------------------------
  // Queries
  // -----------------------------------------------------------------------

  cellKey(x: number, y: number, z: number): string {
    return `${x},${y},${z}`;
  }

  isOccupied(x: number, y: number, z: number, excludeTokenId?: string): boolean {
    const key = this.cellKey(x, y, z);
    const occupant = this._occupiedCells.get(key);
    if (!occupant) return false;
    if (excludeTokenId && occupant === excludeTokenId) return false;
    return true;
  }

  isBlocked(x: number, y: number, z: number): boolean {
    return this.blocked.has(this.cellKey(x, y, z)) || this._blockedCells.has(this.cellKey(x, y, z));
  }

  inBounds(x: number, y: number, z: number): boolean {
    return x >= 0 && x < this.meta.w && y >= 0 && y < this.meta.h && z >= 0 && z < this.meta.d;
  }

  getToken(id: string): MirrorToken | undefined {
    return this.tokens.get(id);
  }

  // -----------------------------------------------------------------------
  // Apply MCP events
  // -----------------------------------------------------------------------

  applyEvent(event: ServerEventEnvelope): void {
    switch (event.type) {
      case "STATE_SNAPSHOT":
        this.applySnapshot(event);
        break;
      case "PATCH":
        this.applyPatch(event);
        break;
      case "TOKEN_MOVED":
        this.applyTokenMoved(event);
        break;
      case "OBSTACLE_CREATED":
        this.applyObstacleCreated(event);
        break;
      case "OBSTACLE_UPDATED":
        this.applyObstacleUpdated(event);
        break;
      case "OBSTACLE_DELETED":
        this.applyObstacleDeleted(event);
        break;
      case "MAP_RESIZED":
        this.meta = { ...event.meta };
        log.info("mirror: map resized", { meta: this.meta });
        break;
      case "TERRAIN_PATCH":
      case "FOG_PATCH":
      case "PINGED":
        // Informational; not needed for planning caches.
        break;
    }
  }

  // -----------------------------------------------------------------------
  // Snapshot
  // -----------------------------------------------------------------------

  private applySnapshot(event: Extract<ServerEventEnvelope, { type: "STATE_SNAPSHOT" }>): void {
    const state = event.state as any;

    // Meta
    if (state.grid) {
      this.meta = {
        w: state.grid.cols ?? 20,
        h: state.grid.rows ?? 15,
        d: 1, // Scene schema uses 2D grid; depth comes from MCP server meta
      };
    }

    // Tokens
    this.tokens.clear();
    const tokArr = state.tokens ?? [];
    for (const t of tokArr) {
      // The Scene schema has x/y on tokens; MCP server adds pos/fly/name/color/id
      const token: MirrorToken = {
        id: t.id,
        name: t.name ?? t.label ?? "?",
        color: t.color ?? "#888888",
        fly: t.fly ?? false,
        pos: t.pos ?? { x: t.x ?? 0, y: t.y ?? 0, z: 0 },
      };
      this.tokens.set(token.id, token);
    }

    // Blocked (legacy)
    this.blocked.clear();
    const blockedArr = state.blocked ?? [];
    for (const key of blockedArr) {
      if (typeof key === "string") this.blocked.add(key);
    }

    // Obstacles
    this.obstacles.clear();
    const obsArr = state.obstacles ?? [];
    for (const o of obsArr) {
      this.obstacles.set(o.id, {
        id: o.id,
        pos: { ...o.pos },
        size: { ...o.size },
        kind: o.kind,
      });
    }

    // Meta override from server snapshot if present
    if (state.meta) {
      this.meta = { w: state.meta.w, h: state.meta.h, d: state.meta.d };
    }

    this.rebuildDerivedCaches();
    log.info("mirror: snapshot applied", {
      meta: this.meta,
      tokens: this.tokens.size,
      obstacles: this.obstacles.size,
    });
  }

  // -----------------------------------------------------------------------
  // JSON Patch (RFC 6902 subset)
  // -----------------------------------------------------------------------

  private applyPatch(event: Extract<ServerEventEnvelope, { type: "PATCH" }>): void {
    for (const op of event.patch) {
      const parts = op.path.split("/").filter(Boolean);

      if (parts[0] === "tokens") {
        const tokenId = parts[1];
        if (!tokenId) continue;

        if (op.op === "add" && parts.length === 2) {
          // Add token
          const v = op.value as any;
          this.tokens.set(tokenId, {
            id: v.id ?? tokenId,
            name: v.name ?? "?",
            color: v.color ?? "#888888",
            fly: v.fly ?? false,
            pos: v.pos ?? { x: 0, y: 0, z: 0 },
          });
          this.rebuildOccupied();
        } else if (op.op === "remove" && parts.length === 2) {
          this.tokens.delete(tokenId);
          this.rebuildOccupied();
        } else if (op.op === "replace" && parts.length === 3) {
          const token = this.tokens.get(tokenId);
          if (!token) continue;
          const field = parts[2];
          if (field === "pos") {
            token.pos = op.value as Vec3;
            this.rebuildOccupied();
          } else if (field === "fly") {
            token.fly = op.value as boolean;
          }
        }
      } else if (parts[0] === "blocked") {
        const cellKey = parts[1];
        if (!cellKey) continue;
        if (op.op === "add") {
          this.blocked.add(cellKey);
        } else if (op.op === "remove") {
          this.blocked.delete(cellKey);
        }
      }
    }
  }

  // -----------------------------------------------------------------------
  // Domain events
  // -----------------------------------------------------------------------

  private applyTokenMoved(event: Extract<ServerEventEnvelope, { type: "TOKEN_MOVED" }>): void {
    const token = this.tokens.get(event.id);
    if (token) {
      token.pos = { ...event.to };
      this.rebuildOccupied();
    }
  }

  private applyObstacleCreated(event: Extract<ServerEventEnvelope, { type: "OBSTACLE_CREATED" }>): void {
    const o = event.obstacle;
    this.obstacles.set(o.id, {
      id: o.id,
      pos: { ...o.pos },
      size: { ...o.size },
      kind: o.kind,
    });
    this.rebuildBlockedCells();
  }

  private applyObstacleUpdated(event: Extract<ServerEventEnvelope, { type: "OBSTACLE_UPDATED" }>): void {
    const o = event.obstacle;
    this.obstacles.set(o.id, {
      id: o.id,
      pos: { ...o.pos },
      size: { ...o.size },
      kind: o.kind,
    });
    this.rebuildBlockedCells();
  }

  private applyObstacleDeleted(event: Extract<ServerEventEnvelope, { type: "OBSTACLE_DELETED" }>): void {
    this.obstacles.delete(event.id);
    this.rebuildBlockedCells();
  }

  // -----------------------------------------------------------------------
  // Derived cache rebuild
  // -----------------------------------------------------------------------

  private rebuildDerivedCaches(): void {
    this.rebuildOccupied();
    this.rebuildBlockedCells();
  }

  private rebuildOccupied(): void {
    this._occupiedCells.clear();
    for (const t of this.tokens.values()) {
      this._occupiedCells.set(this.cellKey(t.pos.x, t.pos.y, t.pos.z), t.id);
    }
  }

  private rebuildBlockedCells(): void {
    this._blockedCells.clear();
    for (const obs of this.obstacles.values()) {
      for (let dz = 0; dz < obs.size.d; dz++) {
        for (let dy = 0; dy < obs.size.h; dy++) {
          for (let dx = 0; dx < obs.size.w; dx++) {
            this._blockedCells.add(this.cellKey(obs.pos.x + dx, obs.pos.y + dy, obs.pos.z + dz));
          }
        }
      }
    }
  }

  // -----------------------------------------------------------------------
  // Debug snapshot (redacted)
  // -----------------------------------------------------------------------

  redactedSnapshot(includeTerrain = false): Record<string, unknown> {
    return {
      meta: { ...this.meta },
      tokens: [...this.tokens.values()].map((t) => ({
        id: t.id,
        name: t.name,
        pos: t.pos,
        fly: t.fly,
      })),
      obstacles: [...this.obstacles.values()].map((o) => ({
        id: o.id,
        pos: o.pos,
        size: o.size,
        kind: o.kind,
      })),
      blockedLegacyCount: this.blocked.size,
      derivedOccupiedCount: this._occupiedCells.size,
      derivedBlockedCount: this._blockedCells.size,
    };
  }
}
