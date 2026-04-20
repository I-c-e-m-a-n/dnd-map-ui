# QoL Commands & Visual Affordances

## Command Reference

All commands are entered in the CommandBar at the bottom of the viewport. Commands starting with `/fx`, `/measure`, `/z`, and `/focus` are intercepted client-side and converted to MCP intents or local actions. All other `/` commands fall through to the server's TEXT_COMMAND handler.

### Effect Commands

| Command | Description |
|---------|-------------|
| `/fx sphere <palette> radius <r> at <x y z> [ttl <ms>]` | Create a sphere effect |
| `/fx ring <palette> radius <r> at <x y z> [ttl <ms>]` | Create a ring/arcane circle |
| `/fx cone <palette> length <l> angle <a> from <x y z> toward <x y z> [ttl <ms>]` | Create a cone |
| `/fx line <palette> from <x y z> to <x y z> [ttl <ms>]` | Create a beam/line |
| `/fx box <palette> at <x y z> size <w h> [ttl <ms>]` | Create a rectangular zone |
| `/fx impact <palette> at <x y z> [ttl <ms>]` | Create an impact burst |
| `/fx teleport <palette> at <x y z> [ttl <ms>]` | Create a teleport swirl |
| `/fx melee <palette> at <x y z> toward <x y z> [ttl <ms>]` | Create a melee swing arc |
| `/fx point <palette> at <x y z> [ttl <ms>]` | Create a point marker |
| `/fx cylinder <palette> radius <r> height <h> at <x y z> [ttl <ms>]` | Create a cylinder |
| `/fx delete <id>` | Delete a specific effect by id |
| `/fx clear` | Delete all active effects |

### QoL Commands

| Command | Description |
|---------|-------------|
| `/measure from <x y z> to <x y z>` | Measure distance between two points (cells + feet) |
| `/z <level>` | Set the current z-slice |
| `/focus <tokenId>` | Select a token by id |

### Palette Aliases

The following aliases resolve to their canonical palette name:

| Alias | Palette |
|-------|---------|
| flame | fire |
| frost, cold | ice |
| magic | arcane |
| acid | poison |
| radiant, divine | holy |
| thunder, electric | lightning |
| dark | shadow |
| white | neutral |

### Examples

```
/fx sphere fire radius 3 at 5 5 0 ttl 3000
/fx cone ice length 5 angle 90 from 3 3 0 toward 8 3 0
/fx ring arcane radius 4 at 10 10 0
/fx impact lightning at 7 7 0 ttl 1500
/fx line holy from 0 0 0 to 10 10 0
/fx teleport arcane at 5 5 0 ttl 2000
/fx melee force at 3 3 0 toward 5 3 0 ttl 1000
/fx clear
/measure from 0 0 0 to 3 4 0
/z 2
/focus tok_abc
```

## Visual Affordances

### Action Tray

A horizontal bar of quick-access buttons docked above the command bar. Buttons:

- **Ping** — Switches to the Ping tool
- **Sphere** — Places a fire sphere at the hovered cell (5s TTL)
- **Cone** — Places an ice cone at the hovered cell (5s TTL)
- **Ring** — Places an arcane ring at the hovered cell (5s TTL)
- **Impact** — Places a lightning impact burst (1.5s TTL)
- **Teleport** — Places an arcane teleport swirl (2s TTL)
- **Clear** — Deletes all active effects

### FX Tool (X key)

Press `X` to activate the Place Effect tool. Click any cell to place a sphere effect at that position. For more control over parameters, use the `/fx` commands.

### Hover HUD

A compact overlay at the top-left of the viewport showing:

- **Selection breadcrumbs** — Selected token name, position, fly status
- **Hover cell** — Current cell coordinates (x,y,z)
- **Hover token** — Token name at the hovered cell (if any)
- **Hover effects** — Effect kinds at the hovered cell (if any)

### Timeline Log

A scrolling event log at the bottom-right showing the last 30 events:

- Effect created/deleted (with expired indicator)
- Pings
- Other domain events

Events are shown newest-first with age timestamps.

### Keyboard Shortcuts

| Key | Action |
|-----|--------|
| V | Select/Move tool |
| B | Block Cell tool |
| T | Terrain Paint tool |
| F | Fog Paint tool |
| O | Add Obstacle tool |
| E | Edit Obstacle tool |
| P | Ping tool |
| X | Place Effect tool |
