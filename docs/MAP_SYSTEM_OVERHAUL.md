# Map System Overhaul

## Changes Summary

### 1. FX Stabilization
- **Removed** periodic scale pulsing from 3D `EffectMesh` (`MapScene3D.tsx`)
- **Removed** radius oscillation (`pulseR`) from 2D Canvas FX primitives (`primitives.ts`): ring, sphere, point
- Effects now render at static size with only fade-out animation in the last 30% of TTL
- Inner decorative segments on rings still rotate slowly (visual rotation, not position displacement)

### 2. Camera Overhaul

#### Modes
| Mode | Shortcut | Description |
|------|----------|-------------|
| **Orbit** | Default | OrbitControls with chase-camera following selected token |
| **First-Person** | `Ctrl+1` | Pointer-lock mouse-look, camera follows selected token. WASD moves token. |
| **Flythrough** | `Ctrl+3` | Free camera movement. RMB-hold for mouse-look, WASD/QE for movement, Shift for 3x speed boost. |

#### New Keyboard Shortcuts
| Key | Action |
|-----|--------|
| `F` | Focus camera on selected token (or map center if none selected) |
| `Escape` | Exit first-person mode back to orbit |
| `Ctrl+1` | Toggle first-person mode |
| `Ctrl+2` | Top-down view |
| `Ctrl+3` | Toggle flythrough mode |

#### Flythrough Details
- **Base speed**: 8 cells/sec
- **Boost**: 3x when holding Shift
- **Controls**: WASD forward/back/strafe, Q/Space up, E down
- **Mouse**: RMB hold enables mouse-look (no pointer lock needed)
- OrbitControls disabled when flythrough is active

### 3. First-Person Token Movement Fix
- **Root cause**: Keyboard handlers were attached to the viewport `div` element, which loses focus during pointer lock
- **Fix**: Handlers now attached to `window` so they fire regardless of DOM focus state
- WASD/Space/Shift+Space moves the selected token with camera-relative direction in all modes

### 4. Terrain System

#### 4a. Stacking Rule Change
- **Old rule**: Column rendered when `terrain[x,y,z] > 0 && terrain[x,y,z] === terrain[x,y,z+1]` (same type)
- **New rule**: Column rendered when `terrain[x,y,z+1] != 0` AND the cell is supported from below (`z==0` OR `terrain[x,y,z] != 0`)
- Mixed terrain types now stack correctly (e.g., stone on grass)
- Unsupported terrain (floating) does not render columns

#### 4b. Per-Terrain Opacity
- Each terrain type has an independent opacity value (0-1)
- **DM mode cap**: 80% max opacity
- **Player mode cap**: 100% max opacity
- UI: Slider in Terrain panel shows current opacity and cap
- Applied via alpha channel in the per-z-level DataTexture

#### 4c. Fog Side Faces
- Vertical fog walls rendered at boundaries between fog-hidden and revealed cells
- Uses InstancedMesh for performance (single draw call for all side faces)
- Opacity matches view mode: DM 55%, Player 92%
- Only rendered on internal boundaries (not map edges)

### 5. Structure Presets (Stamps)
- **Library**: 14 presets across 4 categories (Basic, Rooms, Fortifications, Natural)
- **Presets**: Wall(3), Wall(5), Corner, Pillar, Platform 3x3, Room 5x5, Room 7x7, Corridor, Round Tower, Battlement, Hill, Stairs(3), Bridge(5)
- **Rotation**: 0/90/180/270 degree rotation before placement
- **Multi-z**: Presets can span multiple z-levels (e.g., tower walls rise 2 levels)
- **UI**: Category buttons expand preset list, rotation buttons, dimension display
- **Placement**: Click map with preset selected to batch-paint all cells via PAINT_TERRAIN

### 6. Fog Occludes Tokens
- **Player mode**: Tokens in fog-hidden cells are completely invisible (not rendered)
- **DM mode**: Tokens in fog-hidden cells are dimmed to 25% opacity
- Affects: token mesh, ground ring, beacon line, fly indicator, name label
- Fog check uses the fog array at the token's exact cell position

## Files Modified

| File | Changes |
|------|---------|
| `ui/src/components/MapScene3D.tsx` | FX static, flythrough camera, fog side faces, fog occludes tokens, terrain stacking rule, terrain opacity, stamp placement, focus hotkey |
| `ui/src/lib/fx/primitives.ts` | Removed pulseR oscillations from ring, sphere, point |
| `ui/src/store/map3dStore.ts` | Added terrainOpacity, selectedPresetId, stampRotation state + actions |
| `ui/src/components/MapInspector.tsx` | Added TerrainOpacityControl, TerrainStampPanel components |
| `ui/src/pages/MapsMVP.tsx` | Fixed keyboard handler attachment (window instead of div) |

## Files Created

| File | Purpose |
|------|---------|
| `ui/src/lib/terrainPresets.ts` | Preset library, rotation, expansion, dimension helpers |
| `ui/src/lib/terrainPresets.test.ts` | 22 tests for presets |
| `docs/MAP_SYSTEM_OVERHAUL.md` | This document |

## Test Results
- **Preset tests**: 22/22 pass
- **Store tests**: 66/66 pass (14 new: 8 opacity + 6 stamp)
- **Total UI tests**: 252/252 pass, zero regressions

## QA Checklist

- [ ] FX: Place sphere/ring/cone effects, verify no bouncing/wobbling
- [ ] FX: Effects fade out smoothly near end of TTL
- [ ] Camera: Ctrl+1 enters first-person with selected token, Escape exits
- [ ] Camera: Ctrl+3 enters flythrough, WASD moves camera, RMB-hold rotates
- [ ] Camera: Flythrough Shift key gives speed boost
- [ ] Camera: F key focuses on selected token (or map center)
- [ ] FP Movement: Select token, enter first-person, WASD/Space moves TOKEN
- [ ] Terrain: Paint different types on z=0 and z=1, verify stacking columns render
- [ ] Terrain: Mixed terrain types stack (grass below, stone above)
- [ ] Terrain: Floating terrain (no support) does not render columns
- [ ] Opacity: Select terrain type, adjust opacity slider, verify map updates
- [ ] Opacity: DM mode caps at 80%, Player mode allows 100%
- [ ] Fog Side: Reveal some fog, verify vertical black walls at fog boundaries
- [ ] Fog Side: DM mode shows translucent walls, Player mode near-opaque
- [ ] Fog Tokens: Place token in fog-hidden cell, verify invisible in Player mode
- [ ] Fog Tokens: Same token dimmed (25%) in DM mode
- [ ] Stamps: Open Terrain panel, expand a category, select preset
- [ ] Stamps: Verify rotation buttons change dimensions display
- [ ] Stamps: Click map to place stamp, verify multi-cell pattern painted
- [ ] Stamps: Multi-z preset (e.g., Pillar) paints across z-levels
