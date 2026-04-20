# Effects System — MCP Authoritative, Procedural FX

## Overview

Effects are server-authoritative visual entities synchronized across all clients via the MCP protocol. They represent spell areas, impact bursts, teleport swirls, melee swings, auras, zones, and other visual overlays on the 3D grid map.

Effects are **procedurally rendered** using Canvas 2D primitives — no external textures or assets are required.

## Effect Entity Schema

```typescript
Effect = {
  id: string,                    // Server-generated (nanoid)
  kind: string,                  // e.g. "spell_cone", "impact_burst", "teleport"
  ownerId?: string,              // tokenId of creator
  anchor: {
    type: "world" | "token",
    pos?: { x, y, z },           // World anchor position
    tokenId?: string,            // Token anchor (follows token)
  },
  shape: {
    type: "point" | "line" | "cone" | "sphere" | "box" | "ring" | "cylinder" | "custom_poly",
    radiusCells?: number,
    lengthCells?: number,
    angleDeg?: number,
    heightCells?: number,
    widthCells?: number,
    from?: Vec3,
    to?: Vec3,
    direction?: { dx, dy },
    points?: CellCoord[],        // Max 64 points for custom_poly
  },
  style: {
    palette: EffectPalette,      // "fire" | "ice" | "arcane" | "necrotic" | etc.
    intensity: number,           // 0..1
    opacity: number,             // 0..1
    stroke?: number,
    glow?: number,
    additive?: boolean,
    label?: string,              // Max 64 chars, rendered above effect
  },
  timing: {
    createdAtServerMs: number,   // Server timestamp at creation
    ttlMs: number,               // 0 = persistent until manually deleted
    phase?: "cast" | "travel" | "impact" | "linger",
  },
  flags?: {
    blocksVision?: boolean,
    occludes?: boolean,
  }
}
```

## Available Palettes

| Palette    | Primary Color   | Use Case                |
|------------|-----------------|-------------------------|
| arcane     | Purple          | Arcane magic, general   |
| fire       | Orange/Red      | Fire spells, explosions |
| ice        | Cyan/Blue       | Cold, frost effects     |
| necrotic   | Green/Dark      | Undead, decay           |
| holy       | Gold/White      | Radiant, divine         |
| lightning  | White/Blue      | Thunder, electricity    |
| poison     | Green/Yellow    | Poison, acid            |
| force      | Silver/White    | Force damage            |
| psychic    | Pink/Purple     | Mind effects            |
| shadow     | Dark Purple     | Darkness, shadow        |
| neutral    | Gray/White      | Unmarked, generic       |

## Protocol

### Intents (Client → Server)

- **CREATE_EFFECT** `{ kind, anchor, shape, style, ttlMs, phase?, flags? }`
- **UPDATE_EFFECT** `{ id, anchor?, shape?, style?, ttlMs?, phase?, flags? }`
- **DELETE_EFFECT** `{ id }`

### Events (Server → All Clients)

- **EFFECT_CREATED** `{ seq, effect }` — Full effect entity
- **EFFECT_UPDATED** `{ seq, effect }` — Full updated effect entity
- **EFFECT_DELETED** `{ seq, id, reason: "manual" | "expired" }`

### Reject Reasons

- `EFFECT_NOT_FOUND` — UPDATE/DELETE on nonexistent effect
- `EFFECT_LIMIT_REACHED` — Max active effects budget exceeded (default 200)
- `RATE_LIMITED` — Too many effect creations per second from one session

## Server Budgets

| Budget                   | Default | Notes                           |
|--------------------------|---------|----------------------------------|
| Max active effects       | 200     | Per map                          |
| Max TTL                  | 600,000ms (10 min) | Clamped on create/update |
| Rate limit               | 10/sec  | Per session                      |
| Custom poly max points   | 64      | Enforced by Zod schema           |
| TTL cleanup interval     | 500ms   | Server-side timer                |

## Snapshot

Effects are included in `STATE_SNAPSHOT` under `gameState.effects` as an array. On reconnect/resync, clients receive the full current effects list.

## Rendering

Effects are rendered procedurally in the Canvas 2D render loop (layer 6b, between fog overlay and tokens). The renderer:

1. Resolves anchor position (world pos or token lookup)
2. Culls effects not on the current z-slice
3. Computes normalized animation time `t` from `createdAtServerMs` and `ttlMs`
4. Dispatches to the appropriate primitive drawer based on `shape.type` and `kind`

### Visual Primitives

| Shape      | Visual                                              |
|------------|-----------------------------------------------------|
| ring       | Pulsing circle with decorative inner arc segments   |
| sphere     | Radial gradient fill with edge ring                 |
| cone       | Wedge with gradient fill and animated sweep line    |
| line       | Glowing beam with traveling dot                     |
| box        | Filled rectangle with animated dashed border        |
| point      | Radial glow with bright core                        |
| cylinder   | Ring + vertical tick marks indicating height         |

### Kind-Based Overrides

| Kind           | Visual                                         |
|----------------|------------------------------------------------|
| impact_burst   | Expanding ring + radial spikes + center flash  |
| teleport       | Spiral arms + pulsing center glow              |
| melee_swing    | Swept arc + trailing afterimage                |

## File Locations

| File | Purpose |
|------|---------|
| `shared/src/mcp/protocol.ts` | Effect schema, intent payloads, event schemas |
| `mcp-map-server/src/effects.ts` | EffectStore (CRUD, TTL, budgets, rate limiting) |
| `mcp-map-server/src/effects.test.ts` | 19 unit tests for EffectStore |
| `mcp-map-server/src/server.ts` | Intent handlers, snapshot inclusion, expiry callback |
| `ui/src/store/map3dStore.ts` | Effects slice, timeline log, event handlers |
| `ui/src/lib/mcpClient.ts` | Effect event types + dispatch |
| `ui/src/lib/fx/palettes.ts` | 11 palette color definitions |
| `ui/src/lib/fx/primitives.ts` | 10 procedural shape drawing functions |
| `ui/src/lib/fx/renderer.ts` | Effect renderer (anchor resolution, dispatch) |
| `ui/src/components/MapCanvas3D.tsx` | FX render layer integration |
| `ui/src/components/ActionTray.tsx` | Quick-access effect buttons |
