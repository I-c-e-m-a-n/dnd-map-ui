# D&D Map UI — MVP

## Architecture

```
┌───────────────────────────────────────────────────────┐
│  UI (React 19 + Vite + Tailwind v4 + Zustand)        │
│  ┌─────────┬─────────────────────────┬──────────┐     │
│  │ Toolbar │  MapCanvas3D (canvas)   │Inspector │     │
│  │         │  + CommandBar           │          │     │
│  └─────────┴─────────────────────────┴──────────┘     │
│          ▲    McpClient (WebSocket)                    │
└──────────┼────────────────────────────────────────────┘
           │  ws://localhost:9090
           ▼
┌───────────────────────────────────────────────────────┐
│  MCP Map Server (authoritative 3D grid)               │
│  GameState: w×h×d integer cells, tokens, blocked set  │
│  Intent → validate → ACK + PATCH broadcast            │
└───────────────────────────────────────────────────────┘
           ▲
           │
┌──────────┴────────────────────────────────────────────┐
│  @dnd-map/shared (protocol v1 + Zod schemas)          │
└───────────────────────────────────────────────────────┘
```

Three packages in a pnpm workspace:

- **shared** (`@dnd-map/shared`) — MCP protocol v1 Zod schemas, reject reasons, error codes, encode/decode helpers
- **mcp-map-server** (`@dnd-map/server`) — Authoritative 3D grid WebSocket server. Seeds demo tokens + wall on startup
- **ui** (`@dnd-map/ui`) — Vite + React 19 + TypeScript + Tailwind v4 + Zustand. Canvas-rendered map with procedural token visuals (no external images)

## Prerequisites

- Node >= 18
- pnpm >= 9

## Quick Start

One command to launch everything (server + UI + ngrok public tunnel):

```bash
./start              # Starts server, UI, and ngrok tunnel
./stop               # Stops all services
```

`./start` outputs the local URL (`http://localhost:5173`) and the ngrok public URL.
PID tracking via `.pids` file; `./stop` kills all tracked processes and cleans up.

Manual alternative:

```bash
pnpm install        # Install all workspace deps
pnpm test           # Run 354 unit tests
pnpm dev            # Start server + UI concurrently (no ngrok)
```

Individual services:

```bash
pnpm dev:server     # MCP map server on ws://localhost:9090
pnpm dev:ui         # Vite dev server on http://localhost:5173
```

Smoke test (headless validation — 354 unit tests + 31 integration assertions):

```bash
./scripts/smoke_map_mvp.sh
```

## Keybindings

### Token Movement (when Select tool active, token selected)

| Key | Action |
|-----|--------|
| W / ArrowUp | Move north (y-1) |
| S / ArrowDown | Move south (y+1) |
| A / ArrowLeft | Move west (x-1) |
| D / ArrowRight | Move east (x+1) |
| Space | Ascend (z+1) — requires fly=true |
| Shift+Space | Descend (z-1) — requires fly=true |

Movement is throttled at 10 intents/sec (100ms cooldown).
Keys are ignored when focus is in an input, textarea, or contentEditable element.

### Mouse

| Action | Input |
|--------|-------|
| Select token | Click on token circle |
| Deselect | Click on empty space |
| Move token | Drag selected token (snap preview at target cell) |
| Pan | Click + drag on empty space |
| Zoom | Mouse wheel (fixed-point zoom) |

### Topbar

| Control | Description |
|---------|-------------|
| − / 1:1 / + | Zoom out / reset / zoom in |
| Grid | Toggle grid line visibility |
| Z selector | Switch visible z-slice (multi-level maps) |
| Status dot | Green=connected, yellow=connecting/reconnecting, gray=disconnected, red=error |

### Command Bar

Type commands in the bottom input bar. Press Enter to execute, Escape to clear.
ArrowUp/Down navigates command history.

| Command | Description |
|---------|-------------|
| `/spawn Name [#color] [x y z]` | Spawn a token at position |
| `/fly on\|off` | Toggle fly on selected token |
| `/block x y z` | Mark cell as blocked |
| `/unblock x y z` | Remove block from cell |
| `/tp x y z` | Teleport selected token (debug, skips adjacency) |

### Inspector (right panel)

Shows selected token's name, color, ID, position (x,y,z), and a fly toggle switch.
The fly toggle sends a `SET_TOKEN_FLY` intent to the server.

## MCP Protocol v1 Summary

Wire format: JSON over WebSocket, one message per frame.
Protocol version: `mcp-map/1`.

### Handshake

```
Client → HELLO {clientId, protocolVersion}
Server → WELCOME {seq:0, sessionId, protocolVersion, serverTime}
Server → STATE_SNAPSHOT {seq:1, state}
```

### Intent → ACK + PATCH

```
Client → INTENT {opId, intentType, payload}
Server → ACK {opId, accepted, reason?}
Server → PATCH {seq, [{op, path, value}]}  (broadcast to all sessions)
```

### Intent Types

| Intent | Payload | Description |
|--------|---------|-------------|
| `SPAWN_TOKEN` | `{name, color?, fly?, at?}` | Create a new token |
| `MOVE_TOKEN` | `{id, to:{x,y,z}}` | Move token one cell (adjacency enforced) |
| `SET_TOKEN_FLY` | `{id, fly}` | Set token's fly flag |
| `CREATE_BLOCK` | `{x, y, z}` | Block a cell |
| `CLEAR_BLOCK` | `{x, y, z}` | Unblock a cell |
| `TEXT_COMMAND` | `{text, selectedTokenId?}` | Slash command (parsed server-side) |

### Sequencing & Resync

- Server events carry monotonically increasing `seq`.
- If client detects a seq gap, it sends `RESYNC_REQUEST{lastSeqSeen}`.
- Server responds with a fresh `STATE_SNAPSHOT`.

### Heartbeat

- Client sends `PING{ts}` periodically; server replies `PONG{ts}`.
- If no PONG within 2× interval, client reconnects.

### Idempotency

- Each intent carries a unique `opId`.
- Server stores recent opIds in a sliding window (256).
- Duplicate opIds receive the cached ACK without re-executing.

## Collision Rules

The server is authoritative. All movement validation happens server-side.

### Move Validation (MOVE_TOKEN)

1. **Token exists** — `TOKEN_NOT_FOUND` if not
2. **In bounds** — `MOVE_OUT_OF_BOUNDS` if target outside 0..w-1, 0..h-1, 0..d-1
3. **Adjacent** — `MOVE_NOT_ADJACENT` if Manhattan distance (|dx|+|dy|+|dz|) ≠ 1
4. **Fly check** — `MOVE_NO_FLY` if dz≠0 and token.fly=false
5. **Not blocked** — `MOVE_BLOCKED` if target cell is in blocked set
6. **Not occupied** — `MOVE_OCCUPIED` if another token is at target cell

### Teleport (/tp) bypasses adjacency check but still enforces bounds, blocked, and occupied.

### Optimistic UI

1. On intent send, UI immediately moves the token (optimistic).
2. On ACK accepted → finalize (remove pending state).
3. On ACK rejected → revert position + snap-back animation (150ms ease-out) + error toast.
4. On authoritative PATCH replacing position → pending state cleared, server value wins.

## Reconnect & Resync

1. WebSocket closes unexpectedly → client enters `reconnecting` state.
2. Exponential backoff: 1s, 2s, 4s, ... up to 30s max.
3. On reconnect → HELLO → WELCOME → if client had previous seq, sends RESYNC_REQUEST.
4. Server responds with full STATE_SNAPSHOT → client rebuilds from scratch.
5. All pending optimistic moves are cleared on snapshot.
6. Status dot in topbar shows current connection state.

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| Status dot stays yellow | Server not running | Run `pnpm dev:server` |
| Tokens don't appear | Snapshot not received | Check WS URL env var |
| Move rejected: MOVE_NOT_ADJACENT | Token moved more than 1 cell | Use /tp for debug teleport |
| Move rejected: MOVE_NO_FLY | Z-axis move without fly | Toggle fly in inspector or `/fly on` |
| State out of sync after reconnect | Seq gap not detected | Client auto-requests resync on reconnect |
| Command bar not working | Not connected | Check connection status dot |

## Project Structure

```
dnd_map_ui/
├── shared/src/
│   ├── mcp/protocol.ts         # MCP protocol v1 schemas + helpers
│   ├── types.ts                # Scene, Token, Wall, Fog v0 schemas
│   └── *.test.ts
├── mcp-map-server/src/
│   ├── game-state.ts           # Authoritative 3D grid logic
│   ├── server.ts               # MapServer (WS, intent routing, patches)
│   ├── text-command.ts         # /spawn /fly /block /unblock /tp parser
│   ├── index.ts                # Entry point (seeds demo encounter)
│   └── *.test.ts
├── ui/src/
│   ├── store/map3dStore.ts     # Zustand: meta, tokens, blocked, UI, optimistic moves
│   ├── lib/
│   │   ├── mcpClient.ts        # McpClient: WS, handshake, intents, reconnect
│   │   ├── mapCamera.ts        # Camera math: pan, zoom, transforms
│   │   ├── keyboardMovement.ts # WASD/Space movement + throttle
│   │   ├── tokenArt.ts         # Procedural token rendering
│   │   └── patterns.ts         # Crate, pillar, door patterns
│   ├── components/
│   │   ├── MapCanvas3D.tsx     # Canvas renderer + drag-move + snap-back
│   │   ├── MapTopbar.tsx       # Zoom, grid, Z-slice, status
│   │   ├── MapToolbar.tsx      # Tool rail
│   │   ├── MapInspector.tsx    # Token details + fly toggle
│   │   └── CommandBar.tsx      # Slash command input + log
│   └── pages/
│       └── MapsMVP.tsx         # Full-page layout + MCP lifecycle
├── scripts/
│   ├── smoke_map_mvp.sh        # Smoke test runner
│   └── smoke_client.mjs        # Headless WS client validation
├── docs/MAPS_UI_MVP.md         # This document
├── pnpm-workspace.yaml
└── package.json
```

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `MAP_SERVER_PORT` | `9090` | WebSocket server port |
| `MAP_WIDTH` | `20` | Grid width (cells) |
| `MAP_HEIGHT` | `15` | Grid height (cells) |
| `MAP_DEPTH` | `4` | Grid depth (z-levels) |
| `VITE_MCP_WS_URL` | `ws://localhost:9090` | WebSocket URL for UI client |

## Test Counts

| Package | Tests |
|---------|-------|
| shared | 77 |
| mcp-map-server | 104 |
| ui | 173 |
| **Total** | **354** |

## Definition of Done (MVP)

- [x] Spawn tokens via command bar or server seed
- [x] Select and move via mouse drag with snap preview
- [x] Select and move via WASD/arrow keys
- [x] Z-axis movement via Space/Shift+Space only when fly=true
- [x] Cannot move into blocked or occupied cells (server-authoritative)
- [x] Rejected moves snap back with 150ms animation + error toast with reason
- [x] WS disconnect → auto-reconnect with exponential backoff → resync snapshot
- [x] Command bar: /spawn, /fly, /block, /unblock, /tp
- [x] Inspector: fly toggle sends SET_TOKEN_FLY intent
- [x] 354 unit tests passing
