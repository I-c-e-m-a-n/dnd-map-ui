# Command Reference — D&D Map UI

Complete reference for all commands available in the command bar. All commands start with `/`.

Type `/help` in the command bar to see a quick summary.

---

## Server Commands

These commands are sent to the MCP server as `TEXT_COMMAND` intents and modify authoritative game state.

### /spawn

Spawn a new token on the map.

```
/spawn <Name> [#color] [x y z]
```

| Parameter | Required | Description |
|-----------|----------|-------------|
| Name | Yes | Token display name |
| #color | No | Hex color (e.g. `#ff0000`). Random if omitted. |
| x y z | No | Grid position. Random placement if omitted. |

**Examples:**
```
/spawn Goblin
/spawn Orc #ff0000
/spawn Dragon #8B0000 5 5 0
/spawn Skeleton 3 4 0
```

### /fly

Toggle flight mode for the selected token.

```
/fly on|off
```

Requires a token to be selected (click a token first).

**Examples:**
```
/fly on
/fly off
```

### /tp

Teleport the selected token to a position.

```
/tp <x> <y> <z>
```

Requires a token to be selected.

**Examples:**
```
/tp 5 5 0
/tp 0 0 1
```

### /block

Mark a cell as impassable. Supports 0.5-step coordinates.

```
/block <x> <y> <z>
```

**Examples:**
```
/block 3 3 0
/block 2.5 4 0
/block 1 1 1
```

### /unblock

Remove an impassable marker from a cell.

```
/unblock <x> <y> <z>
```

**Examples:**
```
/unblock 3 3 0
/unblock 2.5 4 0
```

### /kill

Delete the currently selected token from the map.

```
/kill
```

Requires a token to be selected (click a token first). Can also be done via the "Delete Token" button in the inspector panel.

---

## Paint Commands

These commands directly set terrain or fog on individual cells at the current z-slice.

### /terrain (paint)

Paint terrain type on specific cells.

```
/terrain <type> <x y> [x y ...]
```

| Parameter | Description |
|-----------|-------------|
| type | Terrain type index 0-15 (see palette below) |
| x y | Cell coordinates (integer pairs, multiple allowed) |

**Terrain Palette:**
| Index | Type |
|-------|------|
| 0 | Default (dark) |
| 1 | Grass |
| 2 | Dirt |
| 3 | Water |
| 4 | Stone |
| 5 | Sand |
| 6 | Forest |
| 7 | Lava |
| 8 | Ice/Snow |
| 9 | Wood |
| 10 | Arcane |
| 11 | Dark |
| 12 | Gold |
| 13 | Marble |
| 14 | Swamp |
| 15 | Fire |

**Examples:**
```
/terrain 1 3 3
/terrain 3 0 0 1 0 2 0
/terrain 7 5 5
```

### /fog (paint)

Reveal or hide fog on specific cells at the current z-slice.

```
/fog reveal|hide <x y> [x y ...]
```

**Examples:**
```
/fog reveal 3 3
/fog reveal 0 0 1 0 2 0
/fog hide 5 5
```

---

## Carpet Commands

Fill terrain or fog across a 3D bounding box in a single command.

### /terrain carpet

Fill terrain across a rectangular volume.

```
/terrain carpet <type> <x1 y1 z1> <x2 y2 z2>
/terrain carpet <type> all
```

| Parameter | Description |
|-----------|-------------|
| type | Terrain type index 0-15 |
| x1 y1 z1 | First corner of the bounding box |
| x2 y2 z2 | Opposite corner of the bounding box |
| all | Fill the entire map |

**Examples:**
```
/terrain carpet 1 0 0 0 9 9 0
/terrain carpet 3 2 2 0 5 5 0
/terrain carpet 1 all
/terrain carpet 7 3 3 0 6 6 2
```

### /fog cover

Add fog of war (hide) across a rectangular volume or the entire map.

```
/fog cover <x1 y1 z1> <x2 y2 z2>
/fog cover all
```

**Examples:**
```
/fog cover 0 0 0 9 9 0
/fog cover all
/fog cover 3 3 0 6 6 0
```

### /fog reveal (carpet)

Reveal fog across a rectangular volume or the entire map.

```
/fog reveal <x1 y1 z1> <x2 y2 z2>
/fog reveal all
```

**Examples:**
```
/fog reveal 0 0 0 9 9 0
/fog reveal all
/fog reveal 3 3 0 6 6 0
```

---

## FX Effect Commands

Create, delete, or clear visual effects on the map. Effects are rendered as 3D meshes (spheres, cones, rings, lines, boxes, cylinders).

### /fx (create)

```
/fx <shape> <palette> [parameters...] [at x y z] [ttl <seconds>s]
```

**Shapes:** sphere, ring, cone, line, box, impact, teleport, melee, point, cylinder

**Palettes:** fire, ice, arcane, necrotic, holy, lightning, poison, force, psychic, shadow, neutral

#### Sphere

```
/fx sphere <palette> radius <r> at <x y z> [ttl <t>s]
```

**Examples:**
```
/fx sphere fire radius 3 at 5 5 0
/fx sphere ice radius 2 at 3 3 0 ttl 10s
/fx sphere arcane radius 5 at 5 5 0 ttl 30s
```

#### Ring

```
/fx ring <palette> radius <r> at <x y z> [ttl <t>s]
```

**Examples:**
```
/fx ring arcane radius 3 at 5 5 0
/fx ring holy radius 4 at 5 5 0 ttl 15s
```

#### Cone

```
/fx cone <palette> length <l> angle <a> from <x y z> toward <tx ty tz> [ttl <t>s]
```

**Examples:**
```
/fx cone fire length 5 angle 60 from 2 2 0 toward 7 2 0
/fx cone ice length 4 angle 90 from 5 5 0 toward 5 0 0 ttl 8s
```

#### Line

```
/fx line <palette> from <x1 y1 z1> to <x2 y2 z2> [ttl <t>s]
```

**Examples:**
```
/fx line lightning from 0 0 0 to 9 9 0
/fx line fire from 2 2 0 to 7 7 0 ttl 5s
```

#### Box

```
/fx box <palette> size <w h> at <x y z> [ttl <t>s]
```

**Examples:**
```
/fx box force size 3 3 at 5 5 0
/fx box necrotic size 4 4 at 3 3 0 ttl 10s
```

#### Cylinder

```
/fx cylinder <palette> radius <r> height <h> at <x y z> [ttl <t>s]
```

**Examples:**
```
/fx cylinder poison radius 2 height 3 at 5 5 0
/fx cylinder fire radius 3 height 5 at 5 5 0 ttl 15s
```

#### Impact

Short-lived burst effect (1.5s default TTL).

```
/fx impact <palette> at <x y z>
```

**Examples:**
```
/fx impact lightning at 5 5 0
/fx impact fire at 3 3 0
```

#### Teleport

Swirling teleport effect (2s default TTL).

```
/fx teleport <palette> at <x y z>
```

**Examples:**
```
/fx teleport arcane at 5 5 0
```

#### Melee

Directional melee slash effect.

```
/fx melee <palette> toward <x y z> at <x y z>
```

**Examples:**
```
/fx melee fire toward 6 5 0 at 5 5 0
```

#### Point

Small glowing marker at a position.

```
/fx point <palette> at <x y z> [ttl <t>s]
```

**Examples:**
```
/fx point holy at 5 5 0 ttl 60s
```

### /fx delete

Delete a specific effect by ID.

```
/fx delete <id>
```

### /fx clear

Remove all active effects.

```
/fx clear
```

---

## Quality-of-Life Commands

### /ping

Send a ping marker visible to all players. Auto-fades after 3 seconds.

```
/ping <x> <y> [z] [danger|info]
```

**Examples:**
```
/ping 5 5
/ping 3 3 0 danger
/ping 7 7 1 info
```

### /obstacle add

Create an obstacle at a position. Supports 0.5-step coordinates and sizes.

```
/obstacle add <x> <y> [z] [size <w h d>] [kind <type>]
```

**Examples:**
```
/obstacle add 3 3
/obstacle add 3 3 0 size 2 2 1
/obstacle add 2.5 4 0 size 0.5 3 1 kind wall
/obstacle add 5 5 0 size 1 1 2 kind pillar
```

### /obstacle delete

Delete an obstacle by ID.

```
/obstacle delete <id>
```

### /resize

Change the map dimensions. Server sends a fresh snapshot to all clients after resize.

```
/resize <w> <h> [d]
```

| Parameter | Description |
|-----------|-------------|
| w | Width (x-axis cells, minimum 1) |
| h | Height (y-axis cells, minimum 1) |
| d | Depth (z-layers, minimum 1, default 1) |

**Examples:**
```
/resize 20 20
/resize 30 30 3
/resize 10 10 1
```

### /help

Display a quick command summary in the command bar log.

```
/help
```

---

## View Commands

These commands control the camera and viewport. They do not modify game state.

### /z

Change the current z-slice (vertical level).

```
/z <level>
```

**Examples:**
```
/z 0
/z 1
/z 2
```

### /focus

Focus the camera on a specific token by ID.

```
/focus <tokenId>
```

### /measure

Measure the distance between two 3D points.

```
/measure from <x1 y1 z1> to <x2 y2 z2>
```

**Examples:**
```
/measure from 0 0 0 to 5 5 0
/measure from 2 3 0 to 8 7 1
```

---

## Keyboard Shortcuts

### Tools

| Key | Tool |
|-----|------|
| V | Select/Move |
| B | Block Cell (click-drag to draw rectangle) |
| T | Terrain Paint (click-drag to paint) |
| F | Fog Paint (click-drag to paint) |
| O | Add Obstacle (click-drag to size) |
| E | Edit Obstacle |
| P | Ping |
| 1 | FX Sphere (click to place) |
| 2 | FX Cone (click to place) |
| 3 | FX Ring (click to place) |
| 4 | FX Impact (click to place) |
| 5 | FX Teleport (click to place) |
| 0 | Clear all FX |

### Camera

| Key | Action |
|-----|--------|
| Ctrl+1 | Toggle first-person camera (requires selected token) |
| Ctrl+2 | Top-down view |
| Left-click + drag | Rotate camera (orbit mode) |
| Right-click + drag | Pan camera |
| Scroll wheel | Zoom in/out |
| Middle-click + drag | Zoom |

### Topbar Buttons

| Button | Action |
|--------|--------|
| -/+ (zoom) | Zoom out / Zoom in |
| 1:1 | Reset camera to default position |
| Focus | Focus camera on selected token (or map center) |
| Top | Top-down overhead view |
| Grid | Toggle grid line visibility |
| FP | Toggle first-person camera |
| All Z | Show all z-layers simultaneously |
| WxHxD | Current map dimensions (use /resize to change) |

---

## Test Sequence

A complete walkthrough to verify all commands work. Run these in order after connecting to the server.

```
/help
/resize 15 15 2
/spawn Warrior #ff4444 3 3 0
/spawn Mage #4444ff 7 7 0
/spawn Rogue #44ff44 5 5 0
/terrain carpet 1 0 0 0 14 14 0
/terrain carpet 3 3 3 0 5 5 0
/terrain 4 0 0 1 0 2 0 14 0
/fog cover all
/fog reveal 2 2 0 8 8 0
/block 6 6 0
/block 6.5 7 0
/obstacle add 10 10 0 size 2 2 1 kind wall
/obstacle add 1.5 1 0 size 0.5 3 1 kind wall
/ping 5 5 0
/ping 8 8 0 danger
/fx sphere fire radius 3 at 5 5 0 ttl 15s
/fx ring arcane radius 4 at 7 7 0 ttl 10s
/fx cone ice length 5 angle 60 from 3 3 0 toward 8 3 0 ttl 10s
/fx line lightning from 0 0 0 to 14 14 0 ttl 8s
/fx impact fire at 10 10 0
/fx clear
/z 1
/terrain carpet 9 0 0 1 14 14 1
/z 0
```

After running the sequence:
1. Verify terrain colors appear (green grass, blue water, gray stone).
2. Verify fog covers the map except the revealed 2,2 to 8,8 area. Fog is fully opaque in Player view.
3. Verify blocked cells appear as dark cubes (1 cell / 5ft tall) at 6,6 and 6.5,7.
4. Verify obstacles appear as brown boxes (1 cell / 5ft tall) at 10,10 (2x2) and 1.5,1 (0.5x3).
5. Verify ping rings animate and fade at 5,5 and 8,8. Pings render above fog.
6. Verify FX effects: fire sphere, arcane ring, ice cone, lightning line, fire impact. FX renders above fog.
7. After `/fx clear`, verify all effects disappear.
8. Click a token, press `Ctrl+1` to enter first-person view. Press `Ctrl+1` again to exit.
9. Press `Ctrl+2` for top-down view. Click Focus to return to token.
10. Click "All Z" in the topbar to see both z-levels stacked vertically.
11. Select a token, verify "Delete Token" button in inspector. Click to delete.
12. Select `B` tool, click-drag on map to draw a rectangle of blocked cells.
13. Select `O` tool, click-drag on map to create a sized obstacle.
14. Select `1` tool, click on map to place a fire sphere FX. Press `0` to clear.
