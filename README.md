# D&D Map UI

A real-time, multiplayer 3D tactical map for Dungeons & Dragons encounters. Built with React Three Fiber, Zustand, and a custom MCP (Map Control Protocol) WebSocket server.

## Architecture

```
┌───────────────────────────────────────────────────────┐
│  UI (React 19 + Vite + R3F + Tailwind v4 + Zustand)  │
│  ┌─────────┬─────────────────────────┬──────────┐     │
│  │ Toolbar │  MapScene3D (Three.js)  │Inspector │     │
│  │         │  + CommandBar           │          │     │
│  └─────────┴─────────────────────────┴──────────┘     │
│          ▲    McpClient (WebSocket)                    │
└──────────┼────────────────────────────────────────────┘
           │  ws://localhost:9090
           ▼
┌───────────────────────────────────────────────────────┐
│  MCP Map Server (authoritative 3D grid)               │
│  GameState: w×h×d cells, tokens, obstacles, terrain,  │
│             fog, effects, blocked set                  │
│  Intent → validate → ACK + PATCH broadcast            │
└───────────────────────────────────────────────────────┘
           ▲
           │
┌──────────┴────────────────────────────────────────────┐
│  World Ops Agent (HTTP → MCP intent bridge)            │
│  Stepwise pathfinding, job queue, state mirror         │
└───────────────────────────────────────────────────────┘
           ▲
           │
┌──────────┴────────────────────────────────────────────┐
│  @dnd-map/shared (protocol v2 + Zod schemas)          │
└───────────────────────────────────────────────────────┘
```

Four packages in a pnpm workspace:

- **shared** (`@dnd-map/shared`) — MCP protocol v2 Zod schemas, reject reasons, error codes, encode/decode helpers
- **mcp-map-server** (`@dnd-map/server`) — Authoritative 3D grid WebSocket server with terrain, fog, obstacles, effects, and tokens
- **mcp-world-ops-agent** — HTTP control API that bridges REST requests to MCP intents (token CRUD, terrain, fog, obstacles, effects, save/load, pathfinding)
- **ui** (`@dnd-map/ui`) — Vite + React 19 + React Three Fiber + TypeScript + Tailwind v4 + Zustand. 3D rendered map with distinct creature model geometry

## What this demonstrates

- **Protocol design**: The MCP (Map Control Protocol) uses an intent-validate-ACK/REJECT-PATCH pattern. Clients send typed intents; the authoritative server validates them, rejects with typed reason codes, or ACKs and broadcasts a minimal PATCH to all connected clients. State ownership is unambiguous — the server is the single source of truth.
- **Systems architecture**: pnpm workspace monorepo with strict package boundaries. The `@dnd-map/shared` package owns the protocol contract (Zod schemas + encode/decode helpers). Server and UI import from shared — neither can drift from the contract independently.
- **Type safety end-to-end**: All WebSocket messages are Zod-validated at the boundary. Unrecognized or malformed intents are rejected with typed error codes, never silently dropped.
- **3D real-time rendering**: React Three Fiber with a 3D voxel grid (w×h×d cells), fog-of-war layer, terrain stacking with implicit collision, per-token 3D geometry by creature type, and smooth camera controls.
- **Test coverage**: 551+ tests across all packages covering protocol validation, pathfinding, state transitions, terrain mechanics, and API contracts.

## Protocol Design

The MCP protocol separates intent from state mutation:

```
Client → Server:   { type: "INTENT", payload: { kind: "MOVE_TOKEN", id, to } }
Server → Client:   { type: "ACK",    payload: { intentId } }
                   { type: "PATCH",  payload: { tokens: [{ id, position }] } }
              or:  { type: "REJECT", payload: { intentId, reason: "BLOCKED" } }
```

All intent kinds, reject reasons, and patch types are defined as Zod schemas in `@dnd-map/shared`. The server never mutates state without broadcasting a PATCH. Clients apply patches optimistically but reconcile on REJECT. This pattern ensures every connected client stays in sync without polling.

## Prerequisites

- Node >= 18
- pnpm >= 9

## Quick Start

```bash
pnpm install        # Install all workspace deps
pnpm test           # Run all unit tests
pnpm dev            # Start server + UI concurrently
```

Individual services:

```bash
pnpm dev:server     # MCP map server on ws://localhost:9090
pnpm dev:ui         # Vite dev server on http://localhost:5173
```

## Terrain Mechanics

Terrain is the foundation of every map. The system uses a 3D voxel grid where each cell can hold a terrain type index (0-255). Index 0 means no terrain (empty). Indices 1-15 are built-in palette colors. Indices 16-255 are custom colors registered at runtime.

### Terrain Types (Built-in Palette)

| Index | Name | Hex | Description |
|-------|------|-----|-------------|
| 0 | empty | — | No terrain (void/pit) |
| 1 | stone | `#808080` | Generic stone floor |
| 2 | grass | `#4CAF50` | Outdoor grass |
| 3 | carpet | `#8B4513` | Interior carpet/wood |
| 4 | water | `#2196F3` | Water surface |
| 5 | sand | `#FFD54F` | Desert/beach sand |
| 6 | dirt | `#795548` | Packed earth |
| 7 | snow | `#E0E0E0` | Snow/ice surface |
| 8 | lava | `#FF5722` | Molten lava |
| 9 | void | `#1A1A2E` | Dark void |
| 10 | crystal | `#E040FB` | Magical crystal |
| 11 | mushroom | `#7B1FA2` | Underdark fungal |
| 12 | gold | `#DAA520` | Treasure/gold floor |
| 13 | marble | `#B0C4DE` | Polished marble |
| 14 | swamp | `#556B2F` | Swamp/marsh |
| 15 | fire | `#FF6347` | Fire/scorched ground |

### Custom Terrain Colors

Custom colors are registered via the `REGISTER_TERRAIN_COLOR` intent. The server allocates an index (16-255) and broadcasts the mapping to all clients. Up to 240 custom colors can be registered per session. The TerrainPanel provides a color wheel and recently-used color swatches.

### Painting Terrain

Terrain is painted using the Terrain tool (hotkey: **T** in toolbar). The brush paints on the current z-slice.

- **Brush Size**: Adjustable from 1 to 10 cells (slider in TerrainPanel). A brush of size N paints an NxN square centered on the cursor.
- **Erase**: Select terrain type 0 (empty) to erase terrain.
- **Drag painting**: Hold the mouse button and drag to paint continuously. Duplicate cells within a single drag stroke are deduplicated.

### Terrain Stacking (Implicit Walls)

When the same terrain type exists at two consecutive z-levels at the same (x, y) position, an **implicit terrain stack** is formed. This creates a solid wall/pillar between those z-levels.

**Rules:**
1. A cell at (x, y, z) is **terrain-stacked** if `terrain[x,y,z] > 0` AND `terrain[x,y,z+1] > 0` AND `terrain[x,y,z] === terrain[x,y,z+1]` (same terrain type).
2. A terrain-stacked cell is treated as **blocked** — tokens cannot move into it (same as obstacles and legacy blocks).
3. Stacking is directional: only the lower cell (z) is blocked. The cell at z+1 is the "top" of the stack.
4. Multiple consecutive stacked layers form taller structures. Terrain at z=1, z=2, z=3 (all same type) creates a 2-layer stack.
5. **Different terrain types do not stack.** Stone at z=1 and grass at z=2 do NOT form a wall — both cells remain traversable.

**Visual rendering:**
- `TerrainStackColumns` renders solid colored columns between stacked z-levels in the 3D view.
- The column color matches the lower terrain type's palette color.
- All z-levels render at full opacity.

### Terrain Stack Jumping

Tokens with a **jump** attribute can traverse terrain stacks by climbing on top.

- **jump=0** (default): Cannot cross terrain stacks (blocked as normal).
- **jump=1**: Can cross 1-layer terrain stacks. Token lands on top of the stack (z + 1).
- **jump=N**: Can cross up to N consecutive stacked layers. Token always lands on the highest point of the actual stack, not N levels above.
- Jump is set per-token via the Jump Level control in the Token inspector panel, or via `UPDATE_TOKEN` intent with a `jump` field.
- Jump only applies to **horizontal** movement into terrain-stacked cells. Vertical movement (z-axis) still requires fly.

**Example:**
```
Terrain at (5, 5, 0) = stone
Terrain at (5, 5, 1) = stone   ← stacked (same type)
Terrain at (5, 5, 2) = stone   ← stacked (same type)
```
This is a 2-layer stack. A token at (4, 5, 0) with jump=2 moving east:
- Adjacent cell (5, 5, 0) is terrain-stacked → blocked
- Token jump (2) >= stack height (2) → jump succeeds
- Token lands at (5, 5, 2) — the top of the stack

A token with jump=1 would be blocked (jump < stack height of 2).

### Fog of War

Fog is a separate per-cell layer (0=hidden, 1=revealed). In DM view mode, hidden cells are semi-transparent. In Player view mode, hidden cells are fully opaque black.

- **Reveal**: Fog tool in reveal mode removes fog from cells.
- **Cover**: Fog tool in cover mode adds fog to cells.
- Brush size applies to fog painting (same as terrain).
- `/fog cover all` covers the entire z-slice. `/fog reveal x1 y1 z x2 y2 z` reveals a rectangle.

## Token System

### Token Properties

| Property | Type | Default | Description |
|----------|------|---------|-------------|
| id | string | auto | Unique identifier (nanoid) |
| name | string | required | Display name |
| color | string | required | Hex color code |
| fly | boolean | false | Can move vertically (z-axis) |
| pos | Vec3 | required | Current position {x, y, z} |
| sizeFt | number | 5 | Size in feet (5ft = 1 cell) |
| shape | TokenShape | "cylinder" | Visual 3D model preset |
| jump | number | 0 | Terrain stack jump level |

### Token Shapes (19 presets)

Each shape has a distinct multi-mesh 3D geometry:

- **Utility**: cylinder (default pawn), cube (simple box)
- **Bestiary creatures**: aberration, beast, celestial, construct, dragon, elemental, fey, fiend, giant, humanoid, monstrosity, ooze, plant, undead
- **Legacy**: quadruped, bird, serpent

### Movement Rules

1. **Adjacency**: Tokens move one cell at a time (Manhattan distance = 1).
2. **Fly check**: Z-axis movement requires `fly=true`.
3. **Blocked check**: Target cell must not be blocked (legacy blocks, obstacle occupancy, or terrain stacking).
4. **Occupied check**: Target cell must not contain another token.
5. **Jump**: If target is terrain-stacked and token has sufficient jump level, token lands on top of the stack.

## Obstacles

Obstacles are rectangular volumes defined by position (x, y, z) and size (w, h, d). They occupy all cells within their volume and block movement through those cells.

- **Vertical extension**: Obstacles render with full height based on their `size.d` dimension (d cells tall).
- **Creation**: Obstacle tool (hotkey: C) with rubber-band drag to set width/height. Default depth is 1.
- **Editing**: Obstacle edit tool (hotkey: Q) allows moving, resizing, and deleting obstacles.
- Obstacles use 0.5-cell precision for sub-grid positioning.

## Blocks

Blocks are individual cells marked as impassable. They snap to integer coordinates (no half-cell positions).

- **Creation**: Block tool (hotkey: X) clicks to place blocks at integer grid positions.
- **Deletion**: Select a block and press Delete/Backspace, or use the "Remove Block" button in the inspector.

## Effects (FX)

Visual spell effects with collision detection. Created via `/fx` command or FX tools.

### Effect Shapes

| Shape | Parameters | Description |
|-------|-----------|-------------|
| sphere | radiusCells | Expanding sphere from anchor |
| point | radiusCells | Small impact point |
| ring | radiusCells | Torus ring at anchor |
| cone | lengthCells, angleDeg, direction | Cone wedge from anchor toward direction |
| line | from, to | Lightning/beam between two points |
| box | size | Axis-aligned bounding box |
| cylinder | radiusCells, heightCells | Vertical cylinder |

### Cone 3D Direction

Cones support full 3D direction vectors including vertical tilting. The direction `{dx, dy, dz}` determines:
- **Horizontal yaw**: `atan2(dy, dx)` rotation around the Y axis.
- **Vertical pitch**: `atan2(dz, sqrt(dx^2 + dy^2))` tilt upward/downward.
- Both the visual geometry and the collision hitbox use the full 3D angle calculation.

Example: `/fx cone ice length 5 angle 60 from 0 0 0 toward 5 5 5` creates a cone tilted upward at ~35 degrees.

### FX Collision Detection

Every frame, `FxCollisionDetector` checks all tokens against all active effects. When a token overlaps an effect's volume, a collision notification appears. 5-second cooldown per token:effect pair prevents spam.

## Camera Modes

| Mode | Shortcut | Description |
|------|----------|-------------|
| Orbit | Default | Camera follows selected token. Left-click rotate, middle dolly, right pan. |
| Free | Ctrl+3 | Camera unbound from tokens. Full orbit/pan/zoom control with mouse. |
| First Person | Ctrl+1 | Camera locked to selected token position. WASD+mouse look. Click to lock pointer. |
| Top-Down | Ctrl+2 | Snaps camera directly above map center looking straight down. |

Toggle between modes: orbit → free → first_person → orbit (via toolbar camera toggle button).

## Map Generation

The Map Menu in the Inspector panel provides three ways to create maps:

### Generate Tab

Full control over procedural generation parameters:

- **Biome**: 12 biome recipes — beach, cave, village, mountain_pass, forest, swamp, ruins, desert, arctic, volcano, ship, city_streets
- **Size**: Preset sizes (Small 40x40, Medium 80x80, Large 120x120, Huge 200x200, Epic 500x500) or custom W/H/D
- **Seed**: Integer seed for deterministic generation. Randomize or copy to clipboard.
- **Topology**: flat, rolling, cliffy — controls height variation
- **Water**: none, river, coast, lake
- **Clutter**: low, medium, high — scattered environmental features
- **Encounter Style**: open, chokepoints, mixed — tactical obstacle placement
- **Notes**: Keyword-driven features — bridge, plaza, altar, ruins, shipwreck

Sends `GENERATE_MAP` intent to server. Same spec + seed always produces identical terrain.

### Startup Maps Tab

20 immutable golden maps with fixed seeds. Filterable by name or biome. Each map is generated server-side from its deterministic spec — no golden files need to be shipped to the client.

### Semi-Custom Tab

Quick customization using biome, topology, water, clutter, encounter style, and notes. Uses the current size and seed from the Generate tab.

### Huge Map Warning

Maps exceeding the chunk threshold volume (640,000 cells) display a memory estimate and require confirmation before generation.

## Terrain Materials and Conditions

### Materials Registry

The server maintains a `MaterialsRegistry` mapping terrain indices to material types with associated conditions. Default mappings cover all 15 built-in terrain types.

**Material Categories**: surface, hazard, special, structural, liquid, organic

**Conditions**: Environmental effects triggered when tokens move onto terrain:

| Condition | Severity | Terrain | Message |
|-----------|----------|---------|----------|
| burning | danger | lava, fire | "{token} is subject to {condition}" |
| slippery | warning | ice | "{token} is subject to {condition}" |
| frozen | warning | ice | "{token} is subject to {condition}" |
| difficult_terrain | info | swamp, sand | "{token} is subject to {condition}" |
| magical_aura | info | arcane | "{token} is subject to {condition}" |
| darkness | warning | dark | "{token} is subject to {condition}" |
| acid | danger | swamp | "{token} is subject to {condition}" |
| submerged | warning | water | "{token} is subject to {condition}" |

Conditions are **notices only** — no mechanical effects are applied. The DM interprets them.

### NOTICE Events

When a token moves onto terrain with conditions, the server broadcasts `NOTICE` events to all clients. These appear as color-coded toasts in the bottom-left corner (blue=info, amber=warning, red=danger) and are logged in the Timeline.

## Chunked Storage (Huge Maps)

Maps larger than the chunk threshold use `ChunkStore` for efficient storage:

- **Chunk size**: 32x32x32 cells (configurable)
- **Encoding**: Each chunk is base64-encoded independently
- **Sparse**: All-zero chunks are omitted from snapshots
- **Dirty tracking**: Only modified chunks are re-encoded on updates
- **Backward compatible**: Small maps still use monolithic `terrainB64`/`fogB64`

The chunked format supports maps up to 500x500x500 (125M cells, ~238 MB).

## Save / Load / New Map

- **Save Map**: Downloads current state as a JSON file (terrain, fog, tokens, obstacles, blocks, effects, custom colors).
- **Load Map**: Upload a previously saved JSON file. Sends `LOAD_MAP` intent to replace server state.
- **New Map**: Prompts to save the current map first, then sends `NEW_MAP` intent to reset the server to an empty map with the same dimensions.

All controls are in the Save/Load section at the bottom of the Inspector panel.

## Keybindings

### Tool Hotkeys

| Key | Tool |
|-----|------|
| G | Spawn token |
| X | Block tool |
| R | Fog of war tool |
| C | Obstacle add tool |
| Q | Obstacle edit tool |
| T | Terrain tool |

WASD, Space, Shift, and Arrow keys are reserved for movement and cannot trigger tools.

### Token Movement (Select tool active, token selected)

| Key | Action |
|-----|--------|
| W / ArrowUp | Move north (camera-relative) |
| S / ArrowDown | Move south (camera-relative) |
| A / ArrowLeft | Move west (camera-relative) |
| D / ArrowRight | Move east (camera-relative) |
| Space | Ascend (z+1) — requires fly=true |
| Shift+Space | Descend (z-1) — requires fly=true |
| Delete / Backspace | Delete selected token > obstacle > block |

### Camera Shortcuts

| Key | Action |
|-----|--------|
| Ctrl+1 | Toggle first-person camera |
| Ctrl+2 | Top-down view |
| Ctrl+3 | Toggle free camera |

## MCP Intent Types

| Intent | Payload | Description |
|--------|---------|-------------|
| `SPAWN_TOKEN` | `{name, color, at, shape?, jump?}` | Create a token |
| `MOVE_TOKEN` | `{id, to:{x,y,z}}` | Move token one cell |
| `MOVE_TOKEN_DIR` | `{id, dir:{dx,dy,dz}}` | Directional move with jump support |
| `DELETE_TOKEN` | `{id}` | Remove a token |
| `UPDATE_TOKEN` | `{id, name?, color?, shape?, jump?}` | Update token properties |
| `SET_TOKEN_FLY` | `{id, fly}` | Set fly flag |
| `SET_TOKEN_SIZE` | `{id, sizeFt}` | Set token size |
| `CREATE_BLOCK` | `{x, y, z}` | Block a cell |
| `CLEAR_BLOCK` | `{x, y, z}` | Unblock a cell |
| `PAINT_TERRAIN` | `{z, updates:[{x,y,terrainType}]}` | Paint terrain cells |
| `PAINT_FOG` | `{z, updates:[{x,y,visibility}]}` | Paint fog cells |
| `CREATE_OBSTACLE` | `{pos, size, kind}` | Create obstacle |
| `UPDATE_OBSTACLE` | `{id, pos?, size?, kind?}` | Modify obstacle |
| `DELETE_OBSTACLE` | `{id}` | Remove obstacle |
| `CREATE_EFFECT` | `{kind, anchor, shape, style, ttlMs}` | Create FX effect |
| `UPDATE_EFFECT` | `{id, ...}` | Modify effect |
| `DELETE_EFFECT` | `{id}` | Remove effect |
| `REGISTER_TERRAIN_COLOR` | `{hex}` | Register custom terrain color |
| `RESIZE_MAP` | `{w, h, d}` | Resize the map grid |
| `LOAD_MAP` | `{snapshot}` | Replace entire game state |
| `NEW_MAP` | `{}` | Reset to empty map |
| `GENERATE_MAP` | `{spec: MapSpec}` | Procedurally generate terrain |
| `PING_MAP` | `{at, style?}` | Place a ping marker |
| `TEXT_COMMAND` | `{text, selectedTokenId?}` | Slash command |

## World Ops Agent HTTP API

| Method | Path | Description |
|--------|------|-------------|
| POST | `/v1/move` | Stepwise pathfinding move |
| POST | `/v1/cancel` | Cancel a running job |
| POST | `/v1/terrain` | Paint terrain |
| POST | `/v1/fog` | Paint fog |
| POST | `/v1/obstacles` | Create/update/delete obstacles |
| POST | `/v1/ping` | Place a ping |
| POST | `/v1/tokens` | Spawn/delete/update tokens |
| POST | `/v1/blocks` | Create/clear blocks |
| POST | `/v1/effects` | Create/update/delete effects |
| POST | `/v1/save` | Get current state snapshot |
| POST | `/v1/load` | Load saved snapshot |
| GET | `/v1/state` | Get mirrored state |
| GET | `/v1/jobs` | List all jobs |
| GET | `/v1/jobs/:id` | Get specific job |
| GET | `/health` | Health check |
| GET | `/metrics` | Prometheus metrics |

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `MAP_SERVER_PORT` | `9090` | WebSocket server port |
| `MAP_WIDTH` | `20` | Grid width (cells) |
| `MAP_HEIGHT` | `15` | Grid height (cells) |
| `MAP_DEPTH` | `4` | Grid depth (z-levels) |
| `VITE_MCP_WS_URL` | `ws://localhost:9090` | WebSocket URL for UI client |

## Mobile Support

The UI is responsive. On viewports narrower than 768px:
- Toolbar and Inspector are hidden by default.
- Toggle buttons (T / I) appear at top-left and top-right to show panels as overlays.
- CommandBar remains always visible and usable.

## Startup Map Pack

The startup map pack contains 20 deterministic maps generated from fixed specs. These can be regenerated and verified:

```bash
pnpm gen:startup-maps       # Generate golden JSON files into mcp-map-server/data/startup-maps/
pnpm verify:startup-maps    # Verify golden files match current procgen output
```

If procgen algorithm changes cause drift, the verification script exits with code 1.

## Project Structure

```
dnd_map_ui/
├── shared/src/
│   ├── mcp/protocol.ts         # MCP protocol v2 schemas + helpers
│   ├── mcp/materials.ts        # Materials, conditions, biomes, MapSpec, chunk schemas
│   ├── types.ts                # Scene, Token, Wall, Fog schemas
│   └── *.test.ts
├── mcp-map-server/src/
│   ├── game-state.ts           # Authoritative 3D grid: terrain, fog, obstacles, tokens, jump
│   ├── effects.ts              # Effect store with TTL, rate limiting, CRUD
│   ├── server.ts               # MapServer (WS, intent routing, patches, snapshots)
│   ├── materials.ts            # MaterialsRegistry: categories, types, conditions, index mapping
│   ├── chunk-store.ts          # ChunkStore: chunked terrain/fog for huge maps
│   ├── text-command.ts         # Slash command parser
│   ├── procgen/
│   │   ├── index.ts            # generateMap() entry point with validation + retry
│   │   ├── rng.ts              # SeededRNG (Mulberry32) with fork/shuffle/pick
│   │   ├── noise.ts            # Noise2D/Noise3D (Perlin) with fBm
│   │   ├── primitives.ts       # Stamps, scatter, cellular automata, BSP, flood-fill
│   │   ├── biomes.ts           # 12 biome recipes
│   │   ├── startup-maps.ts     # 20 startup map definitions
│   │   └── procgen.test.ts     # 61 procgen tests
│   ├── index.ts                # Entry point
│   └── *.test.ts
├── mcp-world-ops-agent/src/
│   ├── httpServer.ts           # HTTP API: tokens, blocks, effects, save/load, move, terrain, fog
│   ├── mcpClient.ts            # WS client with reconnect, backpressure, pending ops
│   ├── stateMirror.ts          # Read-only state mirror from MCP events
│   ├── jobQueue.ts             # Async job queue with cancellation
│   └── jobs/                   # moveStepwise, terrain, fog, obstacles, ping executors
├── ui/src/
│   ├── store/map3dStore.ts     # Zustand: state, actions, optimistic moves, patches, notices
│   ├── lib/
│   │   ├── mcpClient.ts        # McpClient: WS, handshake, intents, reconnect, NOTICE events
│   │   ├── keyboardMovement.ts # WASD/Space movement + camera-relative rotation
│   │   ├── fxCommandParser.ts  # /fx command parser (sphere, cone, line, ring, etc.)
│   │   └── tokenArt.ts         # Procedural token rendering for 2D canvas
│   ├── components/
│   │   ├── MapScene3D.tsx      # R3F scene: terrain, tokens, obstacles, effects, cameras
│   │   ├── MapCanvas3D.tsx     # 2D canvas fallback renderer
│   │   ├── MapTopbar.tsx       # Zoom, grid, Z-slice, status, camera controls
│   │   ├── MapToolbar.tsx      # Tool rail with hotkeys
│   │   ├── MapInspector.tsx    # Token/terrain/fog/obstacle/spawn/save-load/map-menu panels
│   │   ├── MapMenu.tsx         # Map Menu: Generate/Startup/SemiCustom tabs
│   │   ├── ConditionNoticeHUD.tsx # Condition notice toast overlay
│   │   ├── CommandBar.tsx      # Slash command input + history + log
│   │   └── FxCollisionHUD.tsx  # Effect collision notification overlay
│   └── pages/
│       └── MapsMVP.tsx         # Full-page layout + MCP lifecycle + NOTICE routing
├── docs/
│   ├── MAPS_UI_MVP.md          # Original MVP spec
│   ├── MCP_WORLD_OPS_AGENT.md  # Agent architecture doc
│   └── COMMAND_REFERENCE.md    # Full slash command reference
├── scripts/
│   ├── gen-startup-maps.ts     # Generate startup map pack golden files
│   ├── verify-startup-maps.ts  # Verify golden files match procgen output
│   ├── smoke_map_mvp.sh        # Smoke test runner
│   └── smoke_client.mjs        # Headless WS client validation
├── pnpm-workspace.yaml
└── package.json
```

## Manual Test Checklist

### Map Generation
- [ ] Open Inspector > Map Menu > Generate tab
- [ ] Select each biome and generate — terrain appears in 3D view
- [ ] Change seed and regenerate — output differs
- [ ] Same seed + same spec — output is identical
- [ ] Change size preset — map dimensions update
- [ ] Toggle to Custom size — enter W/H/D manually
- [ ] Huge map (>200x200x16) — warning shown, confirm dialog appears
- [ ] Notes field: type "bridge" — bridge feature appears in village biome

### Startup Maps
- [ ] Switch to Startup tab — 20 maps listed
- [ ] Filter by "cave" — shows cave maps only
- [ ] Click any startup map — loads correctly
- [ ] Load different startup maps — each is distinct

### Semi-Custom
- [ ] Switch to Custom tab — shared dropdowns control generation
- [ ] Change biome + water + clutter — generate produces varied results

### Condition Notices
- [ ] Generate a cave or volcano map (has lava)
- [ ] Spawn a token and move it onto lava terrain
- [ ] Red notice toast appears: "{name} is subject to burning"
- [ ] Notice auto-dismisses after 6 seconds
- [ ] Notice appears in Timeline log
- [ ] Move token onto ice — amber "slippery" + "frozen" notices
- [ ] Move token onto grass — no notice

### Save/Load Compatibility
- [ ] Generate a map, save it — JSON file downloads
- [ ] Load the saved file — map restores correctly
- [ ] Load an old pre-generation save file — still works (backward compatible)

### Full Test Suite
```bash
pnpm test    # Expected: 551+ tests passing across all packages
```

## Known Limitations

- **No persistence**: Map state lives only in the server process. Saving exports a JSON file for manual reload; there is no database or session store.
- **No auth layer**: Any WebSocket client that can reach the server can send intents. For multiplayer over the internet, place the server behind a proxy with authentication.
- **Single-room only**: The server manages one map at a time. Multiple concurrent sessions are not supported.
- **No undo**: Intents that are ACKed cannot be rolled back. There is no undo/redo history.
- **World Ops Agent is single-threaded**: The pathfinding agent processes one job at a time from its job queue. Large pathfinding jobs on big maps may block subsequent requests.

## License

MIT
