# MCP World Ops Agent

Autonomous agent service that interacts with the D&D grid-map engine exclusively through the MCP map server (WebSocket protocol). It mirrors authoritative state in real time, provides a high-level HTTP control API for world operations, and executes movement as discrete validated steps.

## Architecture Overview

```
┌──────────────────────────────────────────────────────┐
│                   HTTP Clients                       │
│            (curl, scripts, other services)            │
└────────────────────────┬─────────────────────────────┘
                         │  HTTP JSON API (:9100)
┌────────────────────────▼─────────────────────────────┐
│                  HttpServer                           │
│   POST /v1/move, /v1/fog, /v1/terrain, etc.          │
│   GET  /v1/jobs, /v1/state, /metrics                 │
└──┬─────────────┬──────────────┬──────────────────────┘
   │             │              │
   ▼             ▼              ▼
┌──────┐  ┌───────────┐  ┌────────────┐
│ Job  │  │  State    │  │  Metrics   │
│Queue │  │  Mirror   │  │  Registry  │
└──┬───┘  └─────┬─────┘  └────────────┘
   │            │
   │     ┌──────▼──────┐
   │     │  MCP Client │ ◄── WebSocket ──► MCP Map Server (:9090)
   │     └──────┬──────┘
   │            │
   ▼            ▼
┌───────────────────────┐
│     Job Executors     │
│  moveStepwise         │
│  terrain / fog        │
│  obstacles / ping     │
└───────────────────────┘
```

### Components

- **McpClient** — WebSocket connection to MCP server. Handles HELLO/WELCOME handshake, intent dispatch with opId tracking, ACK resolution, heartbeat PING/PONG, reconnect with exponential backoff, seq gap detection with RESYNC_REQUEST, and backpressure (max 32 in-flight intents).
- **StateMirror** — Read-only in-memory mirror of the authoritative world state. Updated ONLY from MCP events (STATE_SNAPSHOT, PATCH, domain events). Provides derived caches: occupiedCells (from tokens) and blockedCells (from obstacles + legacy blocked).
- **JobQueue** — Manages job lifecycle (queued → running → completed/failed/cancelled). Enforces max concurrent jobs (default 2), per-token movement locks, and cancellation via AbortController.
- **Job Executors** — Translate high-level requests into MCP intents. The `moveStepwise` executor implements BFS path planning and step-by-step MOVE_TOKEN_DIR dispatch with replan-on-reject.
- **HttpServer** — Node.js built-in http module. Routes HTTP requests to job creation, query, and state endpoints.
- **Metrics** — Prometheus-style text exposition. Counters, gauges, and histograms for MCP comms health, job throughput, and movement performance.

## State Mirror Rules

### Snapshot
- On first connect (after HELLO/WELCOME), server sends STATE_SNAPSHOT.
- Mirror replaces all state atomically: meta, tokens, obstacles, blocked cells.
- Derived caches (occupied, blocked) are rebuilt.

### Patch Stream
- PATCH messages apply JSON Patch (RFC 6902 subset) to tokens and blocked cells.
- Domain events (TOKEN_MOVED, OBSTACLE_CREATED/UPDATED/DELETED, MAP_RESIZED) update the mirror directly.
- Terrain/fog patches are informational and not stored (not needed for planning).

### Seq Ordering
- Every sequenced message has a monotonically increasing `seq`.
- On gap detection (received seq > lastSeqSeen + 1), agent sends RESYNC_REQUEST.
- RESYNC triggers a full STATE_SNAPSHOT from the server, which replaces the mirror.

### Resync
- Triggered automatically on seq gap or after reconnect.
- All pending jobs continue operating against the updated mirror (no job corruption).

## Movement Workflow

### Step Loop

```
1. Read current position from mirror
2. If already at target → done
3. Plan path via BFS (6-neighbor if flying, 4-neighbor otherwise)
   - Respects blockedCells and occupiedCells at planning time
   - Budget: maxTotalSteps remaining
4. For each step in path:
   a. Compute delta (dx, dy, dz) — must be single-cell Manhattan
   b. Send MOVE_TOKEN_DIR intent via MCP with cause:"text"
   c. Await ACK
   d. If accepted: mirror updates from TOKEN_MOVED/PATCH
   e. If rejected:
      - Log rejection reason
      - If replanOnReject: break inner loop → outer loop replans from current position
      - Else: fail job
   f. Rate limit: sleep to maintain maxStepsPerSecond
5. If inner loop broke out (replan), go to step 1
6. If cancelled (AbortSignal): throw
7. If timeout exceeded: throw
```

### Retries and Replanning
- On MOVE_BLOCKED/MOVE_OCCUPIED: agent waits 50ms for mirror to update, then replans from the authoritative position.
- On disconnect during a move: McpClient reconnects automatically; mirror resyncs; move job continues from the new authoritative position.
- On dynamic obstacle changes mid-job: mirror updates from OBSTACLE_CREATED events; next replan will route around the new obstacle.

## Budgets and Rate Limits

| Parameter | Default | Env Var |
|---|---|---|
| Max in-flight MCP intents | 32 | `MAX_INFLIGHT_INTENTS` |
| Max concurrent jobs | 2 | `MAX_CONCURRENT_JOBS` |
| Max move steps per job | 500 | `DEFAULT_MAX_MOVE_STEPS` |
| Job wall-clock timeout | 60s | `DEFAULT_JOB_TIMEOUT_MS` |
| Max steps per second | 10 | `DEFAULT_MAX_STEPS_PER_SEC` |
| Terrain fill cell cap | 20,000 | `MAX_TERRAIN_FILL_CELLS` |
| Obstacle max dimension | 50 | `MAX_OBSTACLE_DIMENSION` |
| Intent ACK timeout | 5s | `INTENT_TIMEOUT_MS` |
| Heartbeat interval | 10s | `HEARTBEAT_INTERVAL_MS` |
| Heartbeat timeout | 25s | `HEARTBEAT_TIMEOUT_MS` |
| Reconnect base delay | 500ms | `RECONNECT_BASE_MS` |
| Reconnect max delay | 30s | `RECONNECT_MAX_MS` |

When budgets are exceeded, the agent returns HTTP 429 or appropriate error codes.

## API Specification

### POST /v1/move

Start a stepwise movement job.

**Request:**
```json
{
  "tokenId": "tok_abc123",
  "to": { "x": 10, "y": 0, "z": 0 },
  "options": {
    "jumpHeight": 10,
    "allowJump": true,
    "maxStepsPerSecond": 10,
    "replanOnReject": true,
    "stopIfTargetOccupied": true,
    "maxTotalSteps": 500,
    "timeoutMs": 60000
  }
}
```

**Response (202):**
```json
{ "jobId": "job_abc123", "status": "queued" }
```

### POST /v1/cancel

Cancel a job by ID.

**Request:**
```json
{ "jobId": "job_abc123" }
```

**Response (200):**
```json
{ "jobId": "job_abc123", "status": "cancelled" }
```

### GET /v1/jobs

List all jobs.

**Response (200):**
```json
[
  {
    "id": "job_abc123",
    "kind": "MOVE_STEPWISE",
    "status": "running",
    "createdAt": 1707600000000,
    "updatedAt": 1707600005000,
    "progress": {
      "stepsPlanned": 10,
      "stepsCompleted": 5,
      "currentPos": { "x": 5, "y": 0, "z": 0 },
      "targetPos": { "x": 10, "y": 0, "z": 0 }
    },
    "tokenId": "tok_abc123"
  }
]
```

### GET /v1/jobs/:id

Get a single job by ID.

### POST /v1/terrain

Paint terrain.

**Request:**
```json
{
  "z": 0,
  "mode": "brush",
  "terrainType": 1,
  "cells": [{ "x": 0, "y": 0 }, { "x": 1, "y": 0 }]
}
```

### POST /v1/fog

Paint fog.

**Request:**
```json
{
  "z": 0,
  "mode": "brush",
  "visibility": "reveal",
  "cells": [{ "x": 0, "y": 0 }]
}
```

### POST /v1/obstacles

Create, update, or delete obstacles.

**Create:**
```json
{
  "action": "create",
  "pos": { "x": 7, "y": 7, "z": 0 },
  "size": { "w": 2, "h": 2, "d": 1 },
  "kind": "wall"
}
```

**Update:**
```json
{
  "action": "update",
  "id": "obs_123",
  "size": { "w": 3, "h": 3, "d": 1 }
}
```

**Delete:**
```json
{ "action": "delete", "id": "obs_123" }
```

### POST /v1/ping

Send a ping.

**Request:**
```json
{ "at": { "x": 3, "y": 3, "z": 0 }, "style": "danger" }
```

### GET /v1/state

Returns a redacted snapshot of the mirrored state. Add `?includeTerrain=true` for terrain arrays.

### GET /metrics

Returns Prometheus-style text metrics.

## Failure Modes

| Failure | Agent Response |
|---|---|
| WebSocket disconnect | Exponential backoff reconnect. Pending intents rejected. Jobs continue after resync. |
| Seq gap | RESYNC_REQUEST sent. Mirror replaced from fresh snapshot. |
| Move rejected (MOVE_BLOCKED, MOVE_OCCUPIED) | If replanOnReject: replan from authoritative position. Else: fail job. |
| Move rejected (MOVE_OUT_OF_BOUNDS) | Fail job — target unreachable. |
| Intent ACK timeout (5s) | Reject pending op. Job may retry or fail depending on configuration. |
| Heartbeat timeout (25s no PONG) | Force disconnect → reconnect flow. |
| Max in-flight intents reached | HTTP 429 for new requests. backpressure_rejections_total metric incremented. |
| Max concurrent jobs reached | HTTP 429 for new job requests. |
| Per-token lock conflict | HTTP 409 — token already has an active move job. |
| Job timeout (60s) | Job fails with "timeout exceeded". Token remains at last authoritative position. |

## Running

```bash
# Install dependencies
cd dnd_map_ui && pnpm install

# Start MCP server (terminal 1)
pnpm dev:server

# Start agent (terminal 2)
pnpm dev:agent

# Run tests
pnpm test:agent

# Run smoke test (server + agent must be running)
pnpm smoke:agent
```

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `MCP_SERVER_URL` | `ws://localhost:9090` | MCP server WebSocket URL |
| `AGENT_HTTP_PORT` | `9100` | Agent HTTP API port |
| `AGENT_CLIENT_ID` | `world-ops-agent` | Client ID for MCP handshake |
| `LOG_LEVEL` | `info` | Log level: debug, info, warn, error |
| See Budgets table above for all budget env vars | | |
