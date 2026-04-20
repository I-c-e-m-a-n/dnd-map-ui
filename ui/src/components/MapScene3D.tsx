/**
 * MapScene3D — Three.js 3D scene replacing the 2D overhead canvas.
 *
 * Renders:
 *   - Grid floor plane with cell lines
 *   - Terrain-colored cells on the ground
 *   - Fog overlay (semi-transparent black on hidden cells)
 *   - Token meshes (cylinders) with color and floating name labels
 *   - Blocked cells (dark semi-transparent cubes)
 *   - Obstacle boxes (brown semi-transparent)
 *   - Animated ping rings
 *   - Third-person chase camera following the selected token
 *   - First-person camera mode (key 1)
 *   - Click to select/deselect tokens
 *   - Tool interaction plane for terrain/fog/block/obstacle/ping/fx_place painting
 *
 * Uses React Three Fiber + drei for declarative Three.js rendering.
 */

import { useRef, useEffect, useMemo, useCallback, useState, forwardRef, useImperativeHandle } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { OrbitControls, Text, Line } from "@react-three/drei";
import * as THREE from "three";
import { useMap3dStore, cellKey, idx, type MapToken, type MapEffect, type Vec3, type ActiveTool, type TokenShape } from "../store/map3dStore.js";
import type { McpClient } from "../lib/mcpClient.js";
import { BasePuck, TokenCrest } from "../lib/tokens/tokenMeshFactory.js";
import { TERRAIN_PRESETS, expandPreset } from "../lib/terrainPresets.js";

// Structural type for OrbitControls ref (drei wraps three-stdlib internally)
interface OrbitControlsRef {
  target: THREE.Vector3;
  object: THREE.Camera;
  update: () => void;
  enabled: boolean;
  enableRotate: boolean;
  mouseButtons: { LEFT: number; MIDDLE: number; RIGHT: number };
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CELL_SIZE = 1;
const TOKEN_RADIUS = 0.35;
const TOKEN_HEIGHT = 0.8;
const BLOCKED_HEIGHT = 1.0;
const OBSTACLE_HEIGHT = 1.0;
const CAMERA_OFFSET = new THREE.Vector3(0, 6, 8);
const CAMERA_LERP_SPEED = 3;
const FP_EYE_HEIGHT = TOKEN_HEIGHT * 0.75;
const FP_MOVE_SPEED = 5;
const Z_LAYER_HEIGHT = CELL_SIZE;

/** Tools that should disable OrbitControls left-click rotation */
const PAINT_TOOLS = new Set<ActiveTool>([
  "terrain", "fog", "block", "obstacle_add", "obstacle_edit", "ping", "spawn",
  "fx_place", "fx_sphere", "fx_cone", "fx_ring", "fx_impact", "fx_teleport", "fx_clear",
]);

/** Terrain color palette matching the 2D canvas renderer */
const TERRAIN_COLORS_HEX: string[] = [
  "#1a1a2e",  // 0: default — match ground
  "#3a5f3a",  // 1: grass
  "#8B7355",  // 2: dirt
  "#4682B4",  // 3: water
  "#808080",  // 4: stone
  "#F4E0B0",  // 5: sand
  "#2F4F2F",  // 6: forest
  "#8B0000",  // 7: lava
  "#E8E8E8",  // 8: ice/snow
  "#654321",  // 9: wood
  "#4B0082",  // 10: arcane
  "#2E2E2E",  // 11: dark
  "#DAA520",  // 12: gold
  "#B0C4DE",  // 13: marble
  "#556B2F",  // 14: swamp
  "#FF6347",  // 15: fire
];

// ---------------------------------------------------------------------------
// Public handle (for MapTopbar zoom controls)
// ---------------------------------------------------------------------------

export type CameraMode = "orbit" | "first_person" | "free";

export interface MapScene3DHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  resetCamera: () => void;
  toggleCameraMode: () => void;
  focusToken: () => void;
  topDown: () => void;
  panCamera: (dx: number, dz: number) => void;
}

export interface MapScene3DProps {
  mcpClient: McpClient | null;
}

// ---------------------------------------------------------------------------
// Grid Floor — renders grid lines on the XZ plane
// ---------------------------------------------------------------------------

function GridFloor({ w, h, gridOn }: { w: number; h: number; gridOn: boolean }) {
  const geom = useMemo(() => {
    if (!gridOn || w === 0 || h === 0) return null;
    const verts: number[] = [];
    for (let x = 0; x <= w; x++) {
      verts.push(x * CELL_SIZE, 0.001, 0, x * CELL_SIZE, 0.001, h * CELL_SIZE);
    }
    for (let z = 0; z <= h; z++) {
      verts.push(0, 0.001, z * CELL_SIZE, w * CELL_SIZE, 0.001, z * CELL_SIZE);
    }
    const buf = new THREE.BufferGeometry();
    buf.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    return buf;
  }, [w, h, gridOn]);

  if (!gridOn || !geom) return null;

  return (
    <lineSegments geometry={geom} frustumCulled={false}>
      <lineBasicMaterial color="#ffffff" transparent opacity={0.12} />
    </lineSegments>
  );
}

// Pre-parsed RGB values for terrain palette (avoids re-parsing hex every frame)
const TERRAIN_RGB: [number, number, number][] = TERRAIN_COLORS_HEX.map((hex) => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
]);

// ---------------------------------------------------------------------------
// Terrain Cells — single DataTexture plane per z-level (1 draw call)
// ---------------------------------------------------------------------------

/** Parse hex string to [r,g,b]. */
function hexToRgb(hex: string): [number, number, number] {
  const h = hex.startsWith("#") ? hex.slice(1) : hex;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function TerrainCells({ w, h }: { w: number; h: number }) {
  const terrain = useMap3dStore((s) => s.terrain);
  const terrainVersion = useMap3dStore((s) => s.terrainVersion);
  const meta = useMap3dStore((s) => s.meta);
  const zSlice = useMap3dStore((s) => s.zSlice);
  const showAll = useMap3dStore((s) => s.showAllLayers);
  const customTerrainColors = useMap3dStore((s) => s.customTerrainColors);
  const terrainOpacity = useMap3dStore((s) => s.terrainOpacity);

  // Build one DataTexture per rendered z-level
  const layers = useMemo(() => {
    if (terrain.length === 0 || w === 0 || h === 0) return [];
    const zStart = showAll ? 0 : zSlice;
    const zEnd = showAll ? Math.min(meta.d, zSlice + 20) : zSlice + 1;
    const result: { z: number; tex: THREE.DataTexture }[] = [];
    for (let cz = zStart; cz < zEnd; cz++) {
      const data = new Uint8Array(w * h * 4);
      let hasContent = false;
      for (let gy = 0; gy < h; gy++) {
        for (let gx = 0; gx < w; gx++) {
          const ti = idx(gx, gy, cz, meta.w, meta.h);
          const t = terrain[ti];
          const pi = (gy * w + gx) * 4;
          if (t > 0) {
            let r: number, g: number, b: number;
            if (t < TERRAIN_RGB.length) {
              [r, g, b] = TERRAIN_RGB[t];
            } else if (customTerrainColors[t]) {
              [r, g, b] = hexToRgb(customTerrainColors[t]);
            } else {
              continue; // unknown index, skip
            }
            // Per-terrain opacity (default 1.0 if not set)
            const alpha = terrainOpacity[t] ?? 1.0;
            data[pi] = r;
            data[pi + 1] = g;
            data[pi + 2] = b;
            data[pi + 3] = Math.round(alpha * 255);
            hasContent = true;
          }
          // else alpha stays 0 (transparent)
        }
      }
      if (!hasContent) continue;
      const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
      tex.flipY = true;
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.needsUpdate = true;
      result.push({ z: cz, tex });
    }
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terrainVersion, w, h, meta.w, meta.h, meta.d, zSlice, showAll, customTerrainColors, terrainOpacity]);

  if (layers.length === 0) return null;

  return (
    <>
      {layers.map(({ z, tex }) => (
        <mesh
          key={`terrain-z${z}`}
          position={[w * CELL_SIZE / 2, z * Z_LAYER_HEIGHT + 0.002, h * CELL_SIZE / 2]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[w * CELL_SIZE, h * CELL_SIZE]} />
          <meshStandardMaterial map={tex} transparent alphaTest={0.01} />
        </mesh>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// Fog Overlay — single DataTexture plane per z-level (1 draw call)
// ---------------------------------------------------------------------------

function FogOverlay({ w, h }: { w: number; h: number }) {
  const fog = useMap3dStore((s) => s.fog);
  const fogVersion = useMap3dStore((s) => s.fogVersion);
  const meta = useMap3dStore((s) => s.meta);
  const zSlice = useMap3dStore((s) => s.zSlice);
  const showAll = useMap3dStore((s) => s.showAllLayers);
  const viewMode = useMap3dStore((s) => s.viewMode);
  // DM: reduced opacity so DM can see through; Player: fully opaque
  const fogAlpha = viewMode === "dm" ? 180 : 255;

  const layers = useMemo(() => {
    if (fog.length === 0 || w === 0 || h === 0) return [];
    const zStart = showAll ? 0 : zSlice;
    const zEnd = showAll ? Math.min(meta.d, zSlice + 20) : zSlice + 1;
    const result: { z: number; tex: THREE.DataTexture }[] = [];
    for (let cz = zStart; cz < zEnd; cz++) {
      const data = new Uint8Array(w * h * 4);
      let hasHidden = false;
      for (let gy = 0; gy < h; gy++) {
        for (let gx = 0; gx < w; gx++) {
          const fi = idx(gx, gy, cz, meta.w, meta.h);
          const pi = (gy * w + gx) * 4;
          if (fog[fi] === 0) {
            // When showing all layers, upper z-levels get max 5% opacity
            data[pi + 3] = (showAll && cz > 0) ? Math.min(fogAlpha, 13) : fogAlpha;
            hasHidden = true;
          }
          // else alpha stays 0 (transparent = revealed)
        }
      }
      if (!hasHidden) continue;
      const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
      tex.flipY = true;
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.needsUpdate = true;
      result.push({ z: cz, tex });
    }
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fogVersion, w, h, meta.w, meta.h, meta.d, zSlice, showAll, fogAlpha]);

  if (layers.length === 0) return null;

  return (
    <>
      {layers.map(({ z, tex }) => (
        <mesh
          key={`fog-z${z}`}
          position={[w * CELL_SIZE / 2, z * Z_LAYER_HEIGHT + 0.005, h * CELL_SIZE / 2]}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={5}
        >
          <planeGeometry args={[w * CELL_SIZE, h * CELL_SIZE]} />
          <meshBasicMaterial map={tex} transparent depthWrite={false} />
        </mesh>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// Fog Side Faces — vertical fog walls at boundaries between hidden/revealed cells
// Uses InstancedMesh for performance (1 draw call for all side faces)
// ---------------------------------------------------------------------------

const _fogSideDummy = new THREE.Object3D();
const _fogSidePlane = new THREE.PlaneGeometry(CELL_SIZE, Z_LAYER_HEIGHT);

function FogSideFaces({ w, h }: { w: number; h: number }) {
  const fog = useMap3dStore((s) => s.fog);
  const fogVersion = useMap3dStore((s) => s.fogVersion);
  const meta = useMap3dStore((s) => s.meta);
  const zSlice = useMap3dStore((s) => s.zSlice);
  const showAll = useMap3dStore((s) => s.showAllLayers);
  const viewMode = useMap3dStore((s) => s.viewMode);
  const meshRef = useRef<THREE.InstancedMesh>(null);

  const fogSideAlpha = viewMode === "dm" ? 0.55 : 0.92;

  // Collect side faces: for each fog-hidden cell, check 4 horizontal neighbors.
  // If neighbor is revealed (or out of bounds counts as revealed edge), add a face.
  const faces = useMemo(() => {
    if (fog.length === 0 || w === 0 || h === 0) return [];
    const zStart = showAll ? 0 : zSlice;
    const zEnd = showAll ? Math.min(meta.d, zSlice + 20) : zSlice + 1;
    const result: { x: number; y: number; z: number; dir: "n" | "s" | "e" | "w" }[] = [];
    // Neighbors: dx, dy, direction label
    const dirs: [number, number, "n" | "s" | "e" | "w"][] = [
      [0, -1, "n"], [0, 1, "s"], [1, 0, "e"], [-1, 0, "w"],
    ];
    for (let cz = zStart; cz < zEnd; cz++) {
      for (let gy = 0; gy < h; gy++) {
        for (let gx = 0; gx < w; gx++) {
          const fi = idx(gx, gy, cz, meta.w, meta.h);
          if (fog[fi] !== 0) continue; // this cell is revealed, skip
          for (const [dx, dy, dir] of dirs) {
            const nx = gx + dx;
            const ny = gy + dy;
            // Out of bounds = no fog wall needed (edge of map)
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
            const ni = idx(nx, ny, cz, meta.w, meta.h);
            if (fog[ni] !== 0) {
              // Neighbor is revealed — place a fog wall on this edge
              result.push({ x: gx, y: gy, z: cz, dir });
            }
          }
        }
      }
    }
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fogVersion, w, h, meta.w, meta.h, meta.d, zSlice, showAll]);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || faces.length === 0) return;
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i];
      const cx = f.x * CELL_SIZE + CELL_SIZE / 2;
      const cz = f.y * CELL_SIZE + CELL_SIZE / 2;
      const cy = f.z * Z_LAYER_HEIGHT + Z_LAYER_HEIGHT / 2;
      // Position and rotate the plane to face the correct direction
      switch (f.dir) {
        case "n": // face along -Y edge (north)
          _fogSideDummy.position.set(cx, cy, cz - CELL_SIZE / 2);
          _fogSideDummy.rotation.set(0, 0, 0);
          break;
        case "s": // face along +Y edge (south)
          _fogSideDummy.position.set(cx, cy, cz + CELL_SIZE / 2);
          _fogSideDummy.rotation.set(0, Math.PI, 0);
          break;
        case "e": // face along +X edge (east)
          _fogSideDummy.position.set(cx + CELL_SIZE / 2, cy, cz);
          _fogSideDummy.rotation.set(0, Math.PI / 2, 0);
          break;
        case "w": // face along -X edge (west)
          _fogSideDummy.position.set(cx - CELL_SIZE / 2, cy, cz);
          _fogSideDummy.rotation.set(0, -Math.PI / 2, 0);
          break;
      }
      _fogSideDummy.updateMatrix();
      mesh.setMatrixAt(i, _fogSideDummy.matrix);
    }
    mesh.count = faces.length;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [faces]);

  // Update opacity when viewMode changes
  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const mat = mesh.material as THREE.MeshBasicMaterial;
    mat.opacity = fogSideAlpha;
    mat.needsUpdate = true;
  }, [fogSideAlpha]);

  if (faces.length === 0) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[_fogSidePlane, undefined, Math.max(1, faces.length)]}
      renderOrder={5}
    >
      <meshBasicMaterial color="#000000" transparent opacity={fogSideAlpha} depthWrite={false} side={THREE.DoubleSide} />
    </instancedMesh>
  );
}

// ---------------------------------------------------------------------------
// Obstacle Boxes
// ---------------------------------------------------------------------------

function ObstacleMeshes() {
  const obstacles = useMap3dStore((s) => s.obstacles);
  const zSlice = useMap3dStore((s) => s.zSlice);
  const selectedObstacleId = useMap3dStore((s) => s.selectedObstacleId);
  const showAll = useMap3dStore((s) => s.showAllLayers);
  const selectObstacle = useMap3dStore((s) => s.selectObstacle);

  const obsList = useMemo(() => Object.values(obstacles), [obstacles]);

  return (
    <>
      {obsList.map((obs) => {
        // Obstacles are always visible across z-planes (like tokens and FX)
        const isSelected = obs.id === selectedObstacleId;
        const obsHeight = obs.size.d * Z_LAYER_HEIGHT;
        return (
          <mesh
            key={obs.id}
            position={[
              obs.pos.x * CELL_SIZE + (obs.size.w * CELL_SIZE) / 2,
              obs.pos.z * Z_LAYER_HEIGHT + obsHeight / 2,
              obs.pos.y * CELL_SIZE + (obs.size.h * CELL_SIZE) / 2,
            ]}
            frustumCulled={false}
            onClick={(e: ThreeEvent<MouseEvent>) => {
              e.stopPropagation();
              selectObstacle(isSelected ? null : obs.id);
            }}
          >
            <boxGeometry args={[
              obs.size.w * CELL_SIZE * 0.95,
              obsHeight,
              obs.size.h * CELL_SIZE * 0.95,
            ]} />
            <meshStandardMaterial
              color={isSelected ? "#60a5fa" : "#8B6914"}
              transparent
              opacity={isSelected ? 0.6 : 0.4}
            />
          </mesh>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------------------
// Terrain Stacking Visual — InstancedMesh with per-instance color (1 draw call)
// ---------------------------------------------------------------------------

const _stackDummy = new THREE.Object3D();
const _stackGeom = new THREE.BoxGeometry(CELL_SIZE * 0.98, Z_LAYER_HEIGHT, CELL_SIZE * 0.98);
const _stackColor = new THREE.Color();

function TerrainStackColumns({ w, h }: { w: number; h: number }) {
  const terrain = useMap3dStore((s) => s.terrain);
  const terrainVersion = useMap3dStore((s) => s.terrainVersion);
  const meta = useMap3dStore((s) => s.meta);
  const showAll = useMap3dStore((s) => s.showAllLayers);
  const customTerrainColors = useMap3dStore((s) => s.customTerrainColors);
  const meshRef = useRef<THREE.InstancedMesh>(null);

  const columns = useMemo(() => {
    if (meta.d < 2 || terrain.length === 0) return [];
    const result: { x: number; y: number; z: number; color: string }[] = [];
    for (let cz = 0; cz < meta.d - 1; cz++) {
      for (let gy = 0; gy < meta.h; gy++) {
        for (let gx = 0; gx < meta.w; gx++) {
          const above = terrain[idx(gx, gy, cz + 1, meta.w, meta.h)];
          if (above === 0) continue;
          // Solidity rule: voxel is solid if terrain != 0 AND supported from below
          // (z==0 is ground level = always supported; otherwise needs terrain below)
          const supported = cz === 0 || terrain[idx(gx, gy, cz, meta.w, meta.h)] !== 0;
          if (!supported) continue;
          // Color from the above layer (the terrain being supported)
          let color = "#4a4a4a";
          if (above < TERRAIN_COLORS_HEX.length) color = TERRAIN_COLORS_HEX[above];
          else if (customTerrainColors[above]) color = customTerrainColors[above];
          result.push({ x: gx, y: gy, z: cz, color });
        }
      }
    }
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terrainVersion, meta.w, meta.h, meta.d, customTerrainColors]);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || columns.length === 0) return;
    for (let i = 0; i < columns.length; i++) {
      const col = columns[i];
      _stackDummy.position.set(
        col.x * CELL_SIZE + CELL_SIZE / 2,
        col.z * Z_LAYER_HEIGHT + Z_LAYER_HEIGHT / 2,
        col.y * CELL_SIZE + CELL_SIZE / 2,
      );
      _stackDummy.updateMatrix();
      mesh.setMatrixAt(i, _stackDummy.matrix);
      _stackColor.set(col.color);
      mesh.setColorAt(i, _stackColor);
    }
    mesh.count = columns.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [columns]);

  if (columns.length === 0) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[_stackGeom, undefined, Math.max(1, columns.length)]}
    >
      <meshStandardMaterial transparent opacity={0.7} />
    </instancedMesh>
  );
}

// ---------------------------------------------------------------------------
// Ping Ring Animation
// ---------------------------------------------------------------------------

function PingRings() {
  const pings = useMap3dStore((s) => s.pings);

  // Pings are always visible regardless of z-slice or fog
  return (
    <group renderOrder={10}>
      {pings.map((p) => (
        <PingSphere key={p.id} ping={p} />
      ))}
    </group>
  );
}

function PingSphere({ ping }: { ping: { id: number; at: Vec3; style: string; ts: number } }) {
  const meshRef = useRef<THREE.Mesh>(null);
  const matRef = useRef<THREE.MeshBasicMaterial>(null);

  const color = ping.style === "danger" ? "#ff5050" : ping.style === "info" ? "#50ff80" : "#64c8ff";

  useFrame(() => {
    const age = Date.now() - ping.ts;
    const progress = Math.min(1, age / 3000);
    const scale = 0.3 + progress * 1.2;
    const alpha = 1 - progress * 0.8;
    if (meshRef.current) {
      meshRef.current.scale.set(scale, scale, scale);
    }
    if (matRef.current) {
      matRef.current.opacity = alpha;
    }
  });

  return (
    <mesh
      ref={meshRef}
      position={[
        (ping.at.x + 0.5) * CELL_SIZE,
        ping.at.z * Z_LAYER_HEIGHT + 0.5,
        (ping.at.y + 0.5) * CELL_SIZE,
      ]}
    >
      <sphereGeometry args={[0.4, 16, 12]} />
      <meshBasicMaterial
        ref={matRef}
        color={color}
        transparent
        opacity={1}
        depthWrite={false}
      />
    </mesh>
  );
}

// ---------------------------------------------------------------------------
// Ground Plane — clickable floor for tool interactions
// ---------------------------------------------------------------------------

function GroundPlane({
  w,
  h,
  mcpClient,
}: {
  w: number;
  h: number;
  mcpClient: McpClient | null;
}) {
  const activeTool = useMap3dStore((s) => s.activeTool);
  const zSlice = useMap3dStore((s) => s.zSlice);
  const selectedTerrainType = useMap3dStore((s) => s.selectedTerrainType);
  const brushSize = useMap3dStore((s) => s.brushSize);
  const fogReveal = useMap3dStore((s) => s.fogReveal);
  const blocked = useMap3dStore((s) => s.blocked);
  const selectToken = useMap3dStore((s) => s.selectToken);
  const selectObstacle = useMap3dStore((s) => s.selectObstacle);
  const obstacles = useMap3dStore((s) => s.obstacles);
  const showToast = useMap3dStore((s) => s.showToast);

  /** Expand a center cell into a square of cells based on brush size. */
  const expandBrush = useCallback((cx: number, cy: number): { x: number; y: number }[] => {
    const half = Math.floor(brushSize / 2);
    const cells: { x: number; y: number }[] = [];
    for (let dy = -half; dy < brushSize - half; dy++) {
      for (let dx = -half; dx < brushSize - half; dx++) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
          cells.push({ x: nx, y: ny });
        }
      }
    }
    return cells;
  }, [brushSize, w, h]);

  // Track cells painted during a pointer-drag to avoid duplicates
  const paintedCellsRef = useRef<Set<string>>(new Set());
  const isDragging = useRef(false);
  // Rubber-band drag for block/obstacle: start point tracked for rectangle fill
  const dragStartRef = useRef<{ cx: number; cy: number } | null>(null);

  const worldToCell = useCallback((point: THREE.Vector3) => {
    // Obstacle tool uses 0.5 increments for sub-cell precision; block tool snaps to integers
    if (activeTool === "obstacle_add") {
      const cx = Math.round(point.x / CELL_SIZE * 2) / 2;
      const cy = Math.round(point.z / CELL_SIZE * 2) / 2;
      return { cx, cy };
    }
    const cx = Math.floor(point.x / CELL_SIZE);
    const cy = Math.floor(point.z / CELL_SIZE);
    return { cx, cy };
  }, [activeTool]);

  const handleToolAction = useCallback(
    (cx: number, cy: number) => {
      if (cx < 0 || cx >= w || cy < 0 || cy >= h) return;

      switch (activeTool) {
        case "select": {
          // Check if clicked cell is a block — select it if so
          const blockKey = cellKey(cx, cy, zSlice);
          if (blocked.has(blockKey)) {
            useMap3dStore.getState().selectBlock(blockKey);
            useMap3dStore.getState().selectObstacle(null);
            selectToken(null);
          } else {
            // Check if clicked cell is inside an obstacle
            const hitObs = Object.values(obstacles).find(
              (obs) =>
                cx >= obs.pos.x &&
                cx < obs.pos.x + obs.size.w &&
                cy >= obs.pos.y &&
                cy < obs.pos.y + obs.size.h &&
                zSlice >= obs.pos.z &&
                zSlice < obs.pos.z + obs.size.d
            );
            if (hitObs) {
              useMap3dStore.getState().selectObstacle(hitObs.id);
              useMap3dStore.getState().selectBlock(null);
              selectToken(null);
            } else {
              // Deselect everything
              selectToken(null);
              useMap3dStore.getState().selectObstacle(null);
              useMap3dStore.getState().selectBlock(null);
            }
          }
          break;
        }

        case "terrain":
          if (mcpClient) {
            // Check if a structure preset (stamp) is selected
            const { selectedPresetId, stampRotation } = useMap3dStore.getState();
            if (selectedPresetId) {
              const preset = TERRAIN_PRESETS.find((p) => p.id === selectedPresetId);
              if (preset) {
                const stampCells = expandPreset(preset, cx, cy, stampRotation);
                // Group by z-level and batch-paint each level
                const byZ = new Map<number, { x: number; y: number }[]>();
                for (const c of stampCells) {
                  const absZ = zSlice + c.z;
                  if (!byZ.has(absZ)) byZ.set(absZ, []);
                  byZ.get(absZ)!.push({ x: c.x, y: c.y });
                }
                for (const [z, cells] of byZ) {
                  mcpClient.sendIntent("PAINT_TERRAIN", {
                    z,
                    terrainType: selectedTerrainType,
                    mode: "brush",
                    cells,
                  });
                }
              }
            } else {
              const brushCells = expandBrush(cx, cy);
              const newCells = brushCells.filter((c) => !paintedCellsRef.current.has(`${c.x},${c.y}`));
              if (newCells.length > 0) {
                for (const c of newCells) paintedCellsRef.current.add(`${c.x},${c.y}`);
                mcpClient.sendIntent("PAINT_TERRAIN", {
                  z: zSlice,
                  terrainType: selectedTerrainType,
                  mode: "brush",
                  cells: newCells,
                });
              }
            }
          }
          break;

        case "fog":
          if (mcpClient) {
            const fogCells = expandBrush(cx, cy);
            const newFogCells = fogCells.filter((c) => !paintedCellsRef.current.has(`${c.x},${c.y}`));
            if (newFogCells.length > 0) {
              for (const c of newFogCells) paintedCellsRef.current.add(`${c.x},${c.y}`);
              mcpClient.sendIntent("FOG_PAINT", {
                z: zSlice,
                visibility: fogReveal ? "reveal" : "hide",
                mode: "brush",
                cells: newFogCells,
              });
            }
          }
          break;

        case "block":
          if (mcpClient) {
            const blockCells = expandBrush(cx, cy);
            for (const c of blockCells) {
              const key = cellKey(c.x, c.y, zSlice);
              if (blocked.has(key)) {
                mcpClient.sendIntent("CLEAR_BLOCK", { x: c.x, y: c.y, z: zSlice });
              } else {
                mcpClient.sendIntent("CREATE_BLOCK", { x: c.x, y: c.y, z: zSlice });
              }
            }
          }
          break;

        case "obstacle_add":
          if (mcpClient) {
            mcpClient.sendIntent("CREATE_OBSTACLE", {
              pos: { x: cx, y: cy, z: zSlice },
              size: { w: 0.5, h: 0.5, d: 1 },
              kind: "wall",
            });
          }
          break;

        case "obstacle_edit": {
          const hitObs = Object.values(obstacles).find(
            (obs) =>
              cx >= obs.pos.x &&
              cx < obs.pos.x + obs.size.w &&
              cy >= obs.pos.y &&
              cy < obs.pos.y + obs.size.h &&
              zSlice >= obs.pos.z &&
              zSlice < obs.pos.z + obs.size.d
          );
          selectObstacle(hitObs?.id ?? null);
          break;
        }

        case "ping":
          if (mcpClient) {
            mcpClient.sendIntent("PING_CELL", {
              cell: { x: cx, y: cy, z: zSlice },
              style: "default",
            });
          }
          break;

        case "spawn": {
          if (mcpClient) {
            const st = useMap3dStore.getState();
            mcpClient.sendIntent("SPAWN_TOKEN", {
              name: st.spawnName || "Token",
              color: st.spawnColor || "#e74c3c",
              at: { x: cx, y: cy, z: zSlice },
              shape: st.spawnShape || "cylinder",
            });
          }
          break;
        }

        case "fx_place":
        case "fx_sphere":
          if (mcpClient) {
            mcpClient.sendIntent("CREATE_EFFECT", {
              kind: "spell_sphere",
              anchor: { type: "world", pos: { x: cx, y: cy, z: zSlice } },
              shape: { type: "sphere", radiusCells: 3 },
              style: { palette: "fire", intensity: 0.8, opacity: 0.6 },
              ttlMs: 15000,
            });
          }
          break;

        case "fx_cone":
          if (mcpClient) {
            mcpClient.sendIntent("CREATE_EFFECT", {
              kind: "spell_cone",
              anchor: { type: "world", pos: { x: cx, y: cy, z: zSlice } },
              shape: { type: "cone", lengthCells: 4, angleDeg: 60, direction: { dx: 1, dy: 0 } },
              style: { palette: "ice", intensity: 0.8, opacity: 0.6 },
              ttlMs: 15000,
            });
          }
          break;

        case "fx_ring":
          if (mcpClient) {
            mcpClient.sendIntent("CREATE_EFFECT", {
              kind: "spell_ring",
              anchor: { type: "world", pos: { x: cx, y: cy, z: zSlice } },
              shape: { type: "ring", radiusCells: 3 },
              style: { palette: "arcane", intensity: 0.8, opacity: 0.6 },
              ttlMs: 15000,
            });
          }
          break;

        case "fx_impact":
          if (mcpClient) {
            mcpClient.sendIntent("CREATE_EFFECT", {
              kind: "impact_burst",
              anchor: { type: "world", pos: { x: cx, y: cy, z: zSlice } },
              shape: { type: "point", radiusCells: 2 },
              style: { palette: "lightning", intensity: 1.0, opacity: 0.7 },
              ttlMs: 1500,
            });
          }
          break;

        case "fx_teleport":
          if (mcpClient) {
            mcpClient.sendIntent("CREATE_EFFECT", {
              kind: "teleport",
              anchor: { type: "world", pos: { x: cx, y: cy, z: zSlice } },
              shape: { type: "point" },
              style: { palette: "arcane", intensity: 0.9, opacity: 0.7 },
              ttlMs: 2000,
            });
          }
          break;

        case "fx_clear":
          if (mcpClient) {
            const fxIds = Object.keys(useMap3dStore.getState().effects);
            for (const eid of fxIds) {
              mcpClient.sendIntent("DELETE_EFFECT", { id: eid });
            }
            showToast("info", `Clearing ${fxIds.length} effects`);
          }
          break;
      }
    },
    [activeTool, mcpClient, w, h, zSlice, selectedTerrainType, fogReveal, blocked, obstacles, selectToken, selectObstacle, showToast]
  );

  const onPointerDown = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      paintedCellsRef.current.clear();
      isDragging.current = true;
      const { cx, cy } = worldToCell(e.point);
      dragStartRef.current = { cx, cy };

      // For block and obstacle_add, defer action to pointer-up for rubber-band
      if (activeTool === "block" || activeTool === "obstacle_add") return;

      handleToolAction(cx, cy);
    },
    [worldToCell, handleToolAction, activeTool]
  );

  const onPointerMove = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      if (!isDragging.current) return;
      // Only drag-paint for terrain and fog tools
      if (activeTool !== "terrain" && activeTool !== "fog") return;
      e.stopPropagation();
      const { cx, cy } = worldToCell(e.point);
      handleToolAction(cx, cy);
    },
    [activeTool, worldToCell, handleToolAction]
  );

  const onPointerUp = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      if (!isDragging.current) { isDragging.current = false; return; }
      isDragging.current = false;

      const start = dragStartRef.current;
      if (!start) { paintedCellsRef.current.clear(); return; }

      const { cx: endX, cy: endY } = worldToCell(e.point);

      // Rubber-band rectangle fill for block tool
      if (activeTool === "block" && mcpClient) {
        const x1 = Math.min(start.cx, endX);
        const x2 = Math.max(start.cx, endX);
        const y1 = Math.min(start.cy, endY);
        const y2 = Math.max(start.cy, endY);
        // Use 0.5 step grid
        const step = 0.5;
        for (let bx = x1; bx <= x2; bx += step) {
          for (let by = y1; by <= y2; by += step) {
            const key = cellKey(bx, by, zSlice);
            if (!blocked.has(key)) {
              mcpClient.sendIntent("CREATE_BLOCK", { x: bx, y: by, z: zSlice });
            }
          }
        }
      }

      // Rubber-band rectangle for obstacle_add tool
      if (activeTool === "obstacle_add" && mcpClient) {
        const x1 = Math.min(start.cx, endX);
        const y1 = Math.min(start.cy, endY);
        const obsW = Math.max(0.5, Math.abs(endX - start.cx) || 0.5);
        const obsH = Math.max(0.5, Math.abs(endY - start.cy) || 0.5);
        mcpClient.sendIntent("CREATE_OBSTACLE", {
          pos: { x: x1, y: y1, z: zSlice },
          size: { w: obsW, h: obsH, d: 1 },
          kind: "wall",
        });
      }

      dragStartRef.current = null;
      paintedCellsRef.current.clear();
    },
    [activeTool, mcpClient, worldToCell, zSlice, blocked]
  );

  if (w === 0 || h === 0) return null;

  return (
    <mesh
      position={[w * CELL_SIZE / 2, -0.01, h * CELL_SIZE / 2]}
      rotation={[-Math.PI / 2, 0, 0]}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      receiveShadow
      frustumCulled={false}
    >
      <planeGeometry args={[w * CELL_SIZE, h * CELL_SIZE]} />
      <meshStandardMaterial color="#1a1a2e" />
    </mesh>
  );
}

// ---------------------------------------------------------------------------
// FX Effect Palette → hex color mapping for Three.js materials
// ---------------------------------------------------------------------------

const PALETTE_HEX: Record<string, string> = {
  arcane: "#a064ff",
  fire: "#ff781e",
  ice: "#64c8ff",
  necrotic: "#50c850",
  holy: "#ffe68c",
  lightning: "#b4c8ff",
  poison: "#78dc32",
  force: "#c8c8ff",
  psychic: "#dc64dc",
  shadow: "#503c64",
  neutral: "#c8c8c8",
};

function paletteToHex(name: string): string {
  return PALETTE_HEX[name] ?? PALETTE_HEX.neutral;
}

// ---------------------------------------------------------------------------
// Animated Line — line effect that travels from start to end over 2 seconds
// ---------------------------------------------------------------------------

const LINE_TRAVEL_MS = 2000;
const LINE_STEPS = 10;

function AnimatedLine({
  effect,
  color,
  baseOpacity,
}: {
  effect: MapEffect;
  color: string;
  baseOpacity: number;
}) {
  const lineRef = useRef<any>(null);
  const shape = effect.shape;
  const from = shape.from ?? { x: 0, y: 0, z: 0 };
  const to = shape.to ?? { x: 5, y: 5, z: 0 };

  const p1 = useMemo(() => new THREE.Vector3(
    from.x * CELL_SIZE + CELL_SIZE / 2,
    from.z * Z_LAYER_HEIGHT + 0.3,
    from.y * CELL_SIZE + CELL_SIZE / 2
  ), [from.x, from.y, from.z]);

  const p2 = useMemo(() => new THREE.Vector3(
    to.x * CELL_SIZE + CELL_SIZE / 2,
    to.z * Z_LAYER_HEIGHT + 0.3,
    to.y * CELL_SIZE + CELL_SIZE / 2
  ), [to.x, to.y, to.z]);

  const [endPoint, setEndPoint] = useState(() => p1.clone());

  useFrame(() => {
    const age = Date.now() - effect.timing.createdAtServerMs;
    // Travel in 10% increments over LINE_TRAVEL_MS
    const rawProgress = Math.min(1, age / LINE_TRAVEL_MS);
    const steppedProgress = Math.ceil(rawProgress * LINE_STEPS) / LINE_STEPS;
    const newEnd = p1.clone().lerp(p2, steppedProgress);
    setEndPoint(newEnd);
  });

  return (
    <Line
      ref={lineRef}
      points={[p1, endPoint]}
      color={color}
      lineWidth={4}
      transparent
      opacity={baseOpacity}
    />
  );
}

// ---------------------------------------------------------------------------
// Effect Meshes — renders all active FX effects in 3D
// ---------------------------------------------------------------------------

function EffectMeshes() {
  const effects = useMap3dStore((s) => s.effects);
  const byId = useMap3dStore((s) => s.byId);
  const zSlice = useMap3dStore((s) => s.zSlice);
  const showAll = useMap3dStore((s) => s.showAllLayers);

  const effectList = useMemo(() => Object.values(effects), [effects]);

  return (
    <group renderOrder={10}>
      {effectList.map((fx) => (
        <EffectMesh key={fx.id} effect={fx} byId={byId} zSlice={zSlice} showAll={showAll} />
      ))}
    </group>
  );
}

function EffectMesh({
  effect,
  byId,
  zSlice,
  showAll,
}: {
  effect: MapEffect;
  byId: Record<string, MapToken>;
  zSlice: number;
  showAll: boolean;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const matRef = useRef<THREE.MeshBasicMaterial>(null);

  // Resolve anchor position
  const anchorPos = useMemo(() => {
    if (effect.anchor.type === "token" && effect.anchor.tokenId) {
      const token = byId[effect.anchor.tokenId];
      if (token) {
        return {
          x: token.pos.x * CELL_SIZE + CELL_SIZE / 2,
          y: token.pos.z * Z_LAYER_HEIGHT + 0.1,
          z: token.pos.y * CELL_SIZE + CELL_SIZE / 2,
          worldZ: token.pos.z,
        };
      }
    }
    const pos = effect.anchor.pos ?? { x: 0, y: 0, z: 0 };
    return {
      x: pos.x * CELL_SIZE + CELL_SIZE / 2,
      y: pos.z * Z_LAYER_HEIGHT + 0.1,
      z: pos.y * CELL_SIZE + CELL_SIZE / 2,
      worldZ: pos.z,
    };
  }, [effect.anchor, byId]);

  // Effects are always visible regardless of z-slice

  const color = paletteToHex(effect.style.palette);
  const baseOpacity = effect.style.opacity ?? 0.6;

  // Animate: fade out as TTL progresses (no scale pulsing — FX stay static)
  useFrame(() => {
    const age = Date.now() - effect.timing.createdAtServerMs;
    const ttl = effect.timing.ttlMs;
    const progress = ttl > 0 ? Math.min(1, age / ttl) : 0;
    // Fade out in the last 30% of lifetime
    const fade = progress > 0.7 ? 1 - (progress - 0.7) / 0.3 : 1;

    if (matRef.current) {
      matRef.current.opacity = baseOpacity * fade;
    }
  });

  const shape = effect.shape;

  switch (shape.type) {
    case "sphere":
    case "point": {
      const radius = (shape.radiusCells ?? (shape.type === "point" ? 0.2 : 2)) * CELL_SIZE;
      return (
        <mesh ref={meshRef} position={[anchorPos.x, anchorPos.y + radius / 2, anchorPos.z]}>
          <sphereGeometry args={[radius, 24, 16]} />
          <meshBasicMaterial ref={matRef} color={color} transparent opacity={baseOpacity} depthWrite={false} />
        </mesh>
      );
    }

    case "ring": {
      const radius = (shape.radiusCells ?? 2) * CELL_SIZE;
      return (
        <mesh
          ref={meshRef}
          position={[anchorPos.x, anchorPos.y + 0.05, anchorPos.z]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <torusGeometry args={[radius, radius * 0.15, 12, 48]} />
          <meshBasicMaterial ref={matRef} color={color} transparent opacity={baseOpacity} depthWrite={false} />
        </mesh>
      );
    }

    case "cone": {
      const length = (shape.lengthCells ?? 5) * CELL_SIZE;
      const angle = (shape.angleDeg ?? 60) * (Math.PI / 180);
      const baseRadius = Math.tan(angle / 2) * length;
      // 3D direction — compute yaw (horizontal) and pitch (vertical) from direction vector
      const dir = shape.direction ?? { dx: 1, dy: 0 };
      const dz = (dir as any).dz ?? 0;
      const rotY = -Math.atan2(dir.dy, dir.dx);
      // Pitch: tilt upward/downward based on dz relative to horizontal magnitude
      const horizMag = Math.sqrt(dir.dx * dir.dx + dir.dy * dir.dy);
      const pitch = Math.atan2(dz, horizMag);
      return (
        <group position={[anchorPos.x, anchorPos.y + 0.2, anchorPos.z]} rotation={[0, rotY, 0]}>
          <group rotation={[0, 0, pitch]}>
            <mesh ref={meshRef} position={[length / 2, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
              <coneGeometry args={[baseRadius, length, 24]} />
              <meshBasicMaterial ref={matRef} color={color} transparent opacity={baseOpacity} depthWrite={false} />
            </mesh>
          </group>
        </group>
      );
    }

    case "line": {
      return (
        <AnimatedLine
          effect={effect}
          color={color}
          baseOpacity={baseOpacity}
        />
      );
    }

    case "box": {
      const bw = (shape.widthCells ?? 3) * CELL_SIZE;
      const bh = (shape.heightCells ?? 1) * CELL_SIZE;
      const bd = (shape.widthCells ?? 3) * CELL_SIZE;
      return (
        <mesh ref={meshRef} position={[anchorPos.x, anchorPos.y + bh / 2, anchorPos.z]}>
          <boxGeometry args={[bw, bh, bd]} />
          <meshBasicMaterial ref={matRef} color={color} transparent opacity={baseOpacity * 0.5} depthWrite={false} />
        </mesh>
      );
    }

    case "cylinder": {
      const cr = (shape.radiusCells ?? 2) * CELL_SIZE;
      const ch = (shape.heightCells ?? 3) * CELL_SIZE;
      return (
        <mesh ref={meshRef} position={[anchorPos.x, anchorPos.y + ch / 2, anchorPos.z]}>
          <cylinderGeometry args={[cr, cr, ch, 24]} />
          <meshBasicMaterial ref={matRef} color={color} transparent opacity={baseOpacity * 0.4} depthWrite={false} />
        </mesh>
      );
    }

    default:
      // Fallback: small glowing sphere for unknown shapes
      return (
        <mesh ref={meshRef} position={[anchorPos.x, anchorPos.y + 0.3, anchorPos.z]}>
          <sphereGeometry args={[0.3, 16, 12]} />
          <meshBasicMaterial ref={matRef} color={color} transparent opacity={baseOpacity} depthWrite={false} />
        </mesh>
      );
  }
}

// ---------------------------------------------------------------------------
// Token Mesh — individual token cylinder with label
// ---------------------------------------------------------------------------

function TokenMesh({
  token,
  isSelected,
  onSelect,
  fogHidden = false,
}: {
  token: MapToken;
  isSelected: boolean;
  zSlice: number;
  onSelect: (id: string) => void;
  fogHidden?: boolean;
}) {
  const meshRef = useRef<THREE.Mesh>(null);

  // Scale token geometry by sizeFt (1 cell = 5ft)
  const sizeCells = (token.sizeFt ?? 5) / 5;
  const radius = TOKEN_RADIUS * sizeCells;
  const height = TOKEN_HEIGHT * sizeCells;

  const targetPos = useMemo(() => {
    return new THREE.Vector3(
      token.pos.x * CELL_SIZE + CELL_SIZE / 2,
      token.pos.z * Z_LAYER_HEIGHT + height / 2,
      token.pos.y * CELL_SIZE + CELL_SIZE / 2
    );
  }, [token.pos.x, token.pos.y, token.pos.z, height]);

  // Smooth lerp to target position
  useFrame((_, delta) => {
    if (!meshRef.current) return;
    meshRef.current.position.lerp(targetPos, Math.min(1, delta * 12));
  });

  const shape = token.shape ?? "cylinder";

  // Shape crest + base puck via procedural mesh factory
  const shapeGeometry = useMemo(() => (
    <group>
      <BasePuck r={radius} h={height} color={token.color} selected={isSelected} />
      <TokenCrest shape={shape} r={radius} h={height} color={token.color} selected={isSelected} />
    </group>
  ), [shape, radius, height, token.color, isSelected]);

  // DM fog dimming: reduce opacity to 25% for fog-hidden tokens
  const fogDim = fogHidden ? 0.25 : 1.0;

  return (
    <group>
      <group
        ref={meshRef as any}
        position={[targetPos.x, targetPos.y, targetPos.z]}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          onSelect(token.id);
        }}
      >
        {shapeGeometry}
      </group>

      {/* Ground ring */}
      <mesh
        position={[targetPos.x, token.pos.z * Z_LAYER_HEIGHT + 0.02, targetPos.z]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <ringGeometry args={[radius + 0.02, radius + 0.1, 32]} />
        <meshBasicMaterial
          color={isSelected ? "#60a5fa" : token.color}
          transparent
          opacity={(isSelected ? 0.8 : 0.5) * fogDim}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Vertical beacon line above token */}
      <Line
        points={[
          [targetPos.x, targetPos.y + height / 2, targetPos.z],
          [targetPos.x, targetPos.y + height / 2 + 1.5, targetPos.z],
        ]}
        color={token.color}
        lineWidth={isSelected ? 3 : 1.5}
        transparent
        opacity={0.6 * fogDim}
      />

      {/* Fly indicator */}
      {token.fly && (
        <mesh
          position={[targetPos.x, targetPos.y + height / 2 + 0.15, targetPos.z]}
        >
          <coneGeometry args={[0.08, 0.15, 8]} />
          <meshBasicMaterial color="#60a5fa" transparent opacity={0.8 * fogDim} />
        </mesh>
      )}

      {/* Name label */}
      <Text
        position={[targetPos.x, targetPos.y + height / 2 + (token.fly ? 0.45 : 0.25) + 1.5, targetPos.z]}
        fontSize={0.22}
        color="white"
        anchorX="center"
        anchorY="bottom"
        outlineWidth={0.03}
        outlineColor="#000000"
        fillOpacity={fogDim}
      >
        {token.name}
      </Text>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Blocked Cells — InstancedMesh for all visible blocked cells (1 draw call)
// ---------------------------------------------------------------------------

const _blockedDummy = new THREE.Object3D();
const _blockedGeom = new THREE.BoxGeometry(CELL_SIZE * 0.9, BLOCKED_HEIGHT, CELL_SIZE * 0.9);
function BlockedCells() {
  const blocked = useMap3dStore((s) => s.blocked);
  const zSlice = useMap3dStore((s) => s.zSlice);
  const showAll = useMap3dStore((s) => s.showAllLayers);
  const viewMode = useMap3dStore((s) => s.viewMode);
  // DM: 80% opaque (can see outline), Player: 100% opaque (solid wall)
  const blockOpacity = viewMode === "dm" ? 0.8 : 1.0;
  const meshRef = useRef<THREE.InstancedMesh>(null);

  // Blocked cells are always visible across z-planes (like tokens, obstacles, and FX)
  const visibleBlocks = useMemo(() => {
    const blocks: { x: number; y: number; z: number }[] = [];
    for (const key of blocked) {
      const [xs, ys, zs] = key.split(",").map(Number);
      blocks.push({ x: xs, y: ys, z: zs });
    }
    return blocks;
  }, [blocked]);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    for (let i = 0; i < visibleBlocks.length; i++) {
      const b = visibleBlocks[i];
      _blockedDummy.position.set(
        b.x * CELL_SIZE + CELL_SIZE / 2,
        b.z * Z_LAYER_HEIGHT + BLOCKED_HEIGHT / 2,
        b.y * CELL_SIZE + CELL_SIZE / 2
      );
      _blockedDummy.updateMatrix();
      mesh.setMatrixAt(i, _blockedDummy.matrix);
    }
    mesh.count = visibleBlocks.length;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [visibleBlocks]);

  // Update material opacity when viewMode changes
  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    mat.opacity = blockOpacity;
    mat.transparent = blockOpacity < 1;
    mat.needsUpdate = true;
  }, [blockOpacity]);

  if (visibleBlocks.length === 0) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[_blockedGeom, undefined, Math.max(1, visibleBlocks.length)]}
    >
      <meshStandardMaterial color="#4a1a1a" transparent={blockOpacity < 1} opacity={blockOpacity} />
    </instancedMesh>
  );
}

// ---------------------------------------------------------------------------
// Chase Camera — follows selected token from third-person perspective
// ---------------------------------------------------------------------------

function ChaseCamera({
  controlsRef,
}: {
  controlsRef: React.RefObject<any>;
  cameraMode: CameraMode;
}) {
  const targetRef = useRef(new THREE.Vector3(5, 0, 5));

  useFrame((state, delta) => {
    // Read camera mode directly from store — props through R3F Canvas can be stale
    const { cameraMode, selectedId, byId, setCameraYaw } = useMap3dStore.getState();
    if (cameraMode === "first_person" || cameraMode === "free") return;
    const controls = controlsRef.current;
    if (!controls) return;

    const token = selectedId ? byId[selectedId] : null;
    if (token) {
      const tokenWorldPos = new THREE.Vector3(
        token.pos.x * CELL_SIZE + CELL_SIZE / 2,
        token.pos.z * CELL_SIZE * 2,
        token.pos.y * CELL_SIZE + CELL_SIZE / 2
      );
      targetRef.current.lerp(tokenWorldPos, Math.min(1, delta * CAMERA_LERP_SPEED));
    }

    controls.target.copy(targetRef.current);
    controls.update();

    // Publish orbit camera yaw to store for camera-relative WASD movement
    const cam = controls.object;
    const dx = cam.position.x - controls.target.x;
    const dz = cam.position.z - controls.target.z;
    setCameraYaw(Math.atan2(dx, dz));
  });

  return null;
}

// ---------------------------------------------------------------------------
// First-Person Camera — mouse-look, camera follows selected token
// Token movement is handled by keyboardMovement.ts with yaw-rotated deltas.
// ---------------------------------------------------------------------------

function FirstPersonCamera({
  active,
}: {
  active: boolean;
  mcpClient: McpClient | null;
}) {
  const { camera, gl } = useThree();
  const setCameraYaw = useMap3dStore((s) => s.setCameraYaw);

  const yawRef = useRef(0);
  const pitchRef = useRef(0);
  const lockedRef = useRef(false);
  const initializedRef = useRef(false);

  // Pointer-lock and mouse-look setup (only depends on active + gl)
  useEffect(() => {
    if (!active) {
      if (document.pointerLockElement === gl.domElement) {
        document.exitPointerLock();
      }
      lockedRef.current = false;
      initializedRef.current = false;
      return;
    }

    const requestLock = () => {
      gl.domElement.requestPointerLock();
    };

    const onLockChange = () => {
      lockedRef.current = document.pointerLockElement === gl.domElement;
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!lockedRef.current) return;
      const { sensitivity, invertY } = useMap3dStore.getState().cameraSettings;
      const sens = sensitivity * 0.002;
      yawRef.current -= e.movementX * sens;
      pitchRef.current -= e.movementY * sens * (invertY ? -1 : 1);
      pitchRef.current = Math.max(-Math.PI / 2 + 0.1, Math.min(Math.PI / 2 - 0.1, pitchRef.current));
      // Publish yaw to store for camera-relative keyboard movement
      setCameraYaw(yawRef.current);
    };

    // Initial camera positioning at selected token
    const { selectedId, byId } = useMap3dStore.getState();
    const token = selectedId ? byId[selectedId] : null;
    if (token) {
      camera.position.set(
        token.pos.x * CELL_SIZE + CELL_SIZE / 2,
        token.pos.z * Z_LAYER_HEIGHT + FP_EYE_HEIGHT,
        token.pos.y * CELL_SIZE + CELL_SIZE / 2
      );
      yawRef.current = 0;
      pitchRef.current = 0;
      setCameraYaw(0);
      initializedRef.current = true;
    }

    gl.domElement.addEventListener("click", requestLock);
    document.addEventListener("pointerlockchange", onLockChange);
    document.addEventListener("mousemove", onMouseMove);

    return () => {
      gl.domElement.removeEventListener("click", requestLock);
      document.removeEventListener("pointerlockchange", onLockChange);
      document.removeEventListener("mousemove", onMouseMove);
    };
  }, [active, gl, camera, setCameraYaw]);

  // Every frame: apply yaw/pitch rotation, snap camera to token position
  useFrame(() => {
    if (!active) return;

    // Apply yaw/pitch rotation
    const euler = new THREE.Euler(pitchRef.current, yawRef.current, 0, "YXZ");
    camera.quaternion.setFromEuler(euler);

    // Follow selected token position (reads current state, NOT reactive)
    const { selectedId, byId } = useMap3dStore.getState();
    const token = selectedId ? byId[selectedId] : null;
    if (token) {
      camera.position.set(
        token.pos.x * CELL_SIZE + CELL_SIZE / 2,
        token.pos.z * Z_LAYER_HEIGHT + FP_EYE_HEIGHT,
        token.pos.y * CELL_SIZE + CELL_SIZE / 2
      );
    }
  });

  return null;
}

// ---------------------------------------------------------------------------
// Flythrough Camera — RMB-hold mouse-look, WASD/QE movement, Shift boost
// Camera moves freely through the scene (does not follow any token).
// ---------------------------------------------------------------------------

function FlythroughCamera({ active }: { active: boolean }) {
  const { camera, gl } = useThree();
  const setCameraYaw = useMap3dStore((s) => s.setCameraYaw);

  const yawRef = useRef(0);
  const pitchRef = useRef(-0.3);
  const keysRef = useRef<Set<string>>(new Set());
  const rmbRef = useRef(false);

  // Keyboard and mouse handlers
  useEffect(() => {
    if (!active) {
      keysRef.current.clear();
      rmbRef.current = false;
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName ?? "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      keysRef.current.add(e.key.toLowerCase());
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase());
    };
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 2) rmbRef.current = true;
    };
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 2) rmbRef.current = false;
    };
    const onMouseMove = (e: MouseEvent) => {
      if (!rmbRef.current) return;
      const { sensitivity, invertY } = useMap3dStore.getState().cameraSettings;
      const sens = sensitivity * 0.002;
      yawRef.current -= e.movementX * sens;
      pitchRef.current -= e.movementY * sens * (invertY ? -1 : 1);
      pitchRef.current = Math.max(-Math.PI / 2 + 0.1, Math.min(Math.PI / 2 - 0.1, pitchRef.current));
      setCameraYaw(yawRef.current);
    };
    const onContextMenu = (e: Event) => e.preventDefault();

    // Initialize yaw from current camera orientation
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    yawRef.current = Math.atan2(-dir.x, -dir.z);
    pitchRef.current = Math.asin(Math.max(-1, Math.min(1, dir.y)));
    setCameraYaw(yawRef.current);

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    gl.domElement.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mouseup", onMouseUp);
    window.addEventListener("mousemove", onMouseMove);
    gl.domElement.addEventListener("contextmenu", onContextMenu);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      gl.domElement.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mouseup", onMouseUp);
      window.removeEventListener("mousemove", onMouseMove);
      gl.domElement.removeEventListener("contextmenu", onContextMenu);
    };
  }, [active, gl, camera, setCameraYaw]);

  useFrame((_, delta) => {
    if (!active) return;

    // Apply yaw/pitch rotation
    const euler = new THREE.Euler(pitchRef.current, yawRef.current, 0, "YXZ");
    camera.quaternion.setFromEuler(euler);

    // Movement
    const keys = keysRef.current;
    if (keys.size === 0) return;
    const { flythroughSpeed, flythroughBoost } = useMap3dStore.getState().cameraSettings;
    const boost = keys.has("shift") ? flythroughBoost : 1;
    const speed = flythroughSpeed * CELL_SIZE * boost * delta;

    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const move = new THREE.Vector3();

    if (keys.has("w") || keys.has("arrowup")) move.add(forward);
    if (keys.has("s") || keys.has("arrowdown")) move.sub(forward);
    if (keys.has("a") || keys.has("arrowleft")) move.sub(right);
    if (keys.has("d") || keys.has("arrowright")) move.add(right);
    if (keys.has("q") || keys.has(" ")) move.y += 1;
    if (keys.has("e")) move.y -= 1;

    if (move.lengthSq() > 0) {
      move.normalize().multiplyScalar(speed);
      camera.position.add(move);
    }
  });

  return null;
}

// ---------------------------------------------------------------------------
// FX Collision Detector — checks token overlap with active effects each frame
// ---------------------------------------------------------------------------

let _fxCollisionId = 0;
const _fxCollisionCooldown = new Map<string, number>(); // tokenId:effectId -> last ping ts
const FX_COLLISION_COOLDOWN_MS = 5000;

function FxCollisionDetector() {
  const byId = useMap3dStore((s) => s.byId);
  const effects = useMap3dStore((s) => s.effects);
  const addFxCollision = useMap3dStore((s) => s.addFxCollision);

  useFrame(() => {
    const now = Date.now();
    const tokens = Object.values(byId);
    const fxList = Object.values(effects);
    if (tokens.length === 0 || fxList.length === 0) return;

    for (const token of tokens) {
      for (const fx of fxList) {
        const key = `${token.id}:${fx.id}`;
        const lastPing = _fxCollisionCooldown.get(key) ?? 0;
        if (now - lastPing < FX_COLLISION_COOLDOWN_MS) continue;

        if (isTokenInEffect(token, fx, byId)) {
          _fxCollisionCooldown.set(key, now);
          addFxCollision({
            id: ++_fxCollisionId,
            tokenName: token.name,
            effectKind: fx.kind,
            palette: fx.style.palette,
            ts: now,
          });
        }
      }
    }
  });

  return null;
}

/** Check if a token's cell overlaps with an effect's area. */
function isTokenInEffect(
  token: MapToken,
  fx: MapEffect,
  byId: Record<string, MapToken>
): boolean {
  // Resolve effect anchor world position (in cells)
  let ax: number, ay: number, az: number;
  if (fx.anchor.type === "token" && fx.anchor.tokenId) {
    const anchorToken = byId[fx.anchor.tokenId];
    if (!anchorToken) return false;
    ax = anchorToken.pos.x;
    ay = anchorToken.pos.y;
    az = anchorToken.pos.z;
  } else {
    const pos = fx.anchor.pos ?? { x: 0, y: 0, z: 0 };
    ax = pos.x;
    ay = pos.y;
    az = pos.z;
  }

  const tx = token.pos.x;
  const ty = token.pos.y;
  const tz = token.pos.z;
  const dx = tx - ax;
  const dy = ty - ay;
  const dz = tz - az;
  const dist2d = Math.sqrt(dx * dx + dy * dy);

  const shape = fx.shape;
  switch (shape.type) {
    case "sphere":
    case "point": {
      const r = shape.radiusCells ?? (shape.type === "point" ? 0.5 : 2);
      return dist2d <= r && Math.abs(dz) <= r;
    }
    case "ring": {
      const r = shape.radiusCells ?? 2;
      return dist2d <= r + 0.5 && dist2d >= r - 0.5 && Math.abs(dz) <= 1;
    }
    case "cone": {
      const length = shape.lengthCells ?? 5;
      const halfAngle = ((shape.angleDeg ?? 60) / 2) * (Math.PI / 180);
      const dir = shape.direction ?? { dx: 1, dy: 0 };
      const dirDz = (dir as any).dz ?? 0;
      // 3D distance from anchor to token
      const dist3d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dist3d > length || dist3d === 0) return false;
      // 3D angle between direction vector and vector to token
      const dot = dx * dir.dx + dy * dir.dy + dz * dirDz;
      const dirMag = Math.sqrt(dir.dx * dir.dx + dir.dy * dir.dy + dirDz * dirDz) || 1;
      const cosAngle = dot / (dist3d * dirMag);
      const angleBetween = Math.acos(Math.max(-1, Math.min(1, cosAngle)));
      return angleBetween <= halfAngle;
    }
    case "line": {
      const from = shape.from ?? { x: ax, y: ay, z: az };
      const to = shape.to ?? { x: ax + 5, y: ay, z: az };
      // Distance from point to line segment
      const lx = to.x - from.x;
      const ly = to.y - from.y;
      const len2 = lx * lx + ly * ly;
      if (len2 === 0) return Math.abs(tx - from.x) <= 0.5 && Math.abs(ty - from.y) <= 0.5;
      const t = Math.max(0, Math.min(1, ((tx - from.x) * lx + (ty - from.y) * ly) / len2));
      const projX = from.x + t * lx;
      const projY = from.y + t * ly;
      const d = Math.sqrt((tx - projX) ** 2 + (ty - projY) ** 2);
      return d <= 1.0;
    }
    case "box": {
      const bw = (shape.widthCells ?? 3) / 2;
      const bh = (shape.heightCells ?? 1);
      return Math.abs(dx) <= bw && Math.abs(dy) <= bw && Math.abs(dz) <= bh;
    }
    case "cylinder": {
      const cr = shape.radiusCells ?? 2;
      const ch = shape.heightCells ?? 3;
      return dist2d <= cr && Math.abs(dz) <= ch;
    }
    default:
      return dist2d <= 1;
  }
}

// ---------------------------------------------------------------------------
// Scene Content — all 3D objects inside the Canvas
// ---------------------------------------------------------------------------

function SceneContent({
  mcpClient,
  controlsRef,
  cameraMode,
}: {
  mcpClient: McpClient | null;
  controlsRef: React.RefObject<any>;
  cameraMode: CameraMode;
}) {
  const meta = useMap3dStore((s) => s.meta);
  const byId = useMap3dStore((s) => s.byId);
  const order = useMap3dStore((s) => s.order);
  const selectedId = useMap3dStore((s) => s.selectedId);
  const zSlice = useMap3dStore((s) => s.zSlice);
  const gridOn = useMap3dStore((s) => s.gridOn);
  const selectToken = useMap3dStore((s) => s.selectToken);
  const activeTool = useMap3dStore((s) => s.activeTool);
  const showAll = useMap3dStore((s) => s.showAllLayers);
  const fog = useMap3dStore((s) => s.fog);
  const viewMode = useMap3dStore((s) => s.viewMode);
  const cameraSettings = useMap3dStore((s) => s.cameraSettings);

  const isPaintTool = PAINT_TOOLS.has(activeTool);

  // Scale max camera distance with map size for large grids
  const maxCamDist = useMemo(
    () => Math.max(40, Math.sqrt(meta.w * meta.w + meta.h * meta.h) * CELL_SIZE * 1.5),
    [meta.w, meta.h]
  );

  // Z-level indices for rendering ground planes and grids when showing all layers
  const zLevels = useMemo(() => {
    if (!showAll || meta.d <= 1) return [];
    const levels: number[] = [];
    for (let z = 1; z < meta.d; z++) levels.push(z);
    return levels;
  }, [showAll, meta.d]);

  const onSelectToken = useCallback(
    (id: string) => {
      selectToken(id === selectedId ? null : id);
    },
    [selectToken, selectedId]
  );

  // Initial camera position
  const { camera } = useThree();
  useEffect(() => {
    if (cameraMode === "first_person") return;
    const cx = (meta.w * CELL_SIZE) / 2;
    const cz = (meta.h * CELL_SIZE) / 2;
    // When entering free mode, reset controls target to map center so camera detaches from token
    if (cameraMode === "free") {
      const controls = controlsRef.current;
      if (controls) {
        controls.target.set(cx, 0, cz);
        controls.update();
      }
      return; // Don't reset camera position in free mode — keep current view
    }
    camera.position.set(cx + CAMERA_OFFSET.x, CAMERA_OFFSET.y, cz + CAMERA_OFFSET.z);
    camera.lookAt(cx, 0, cz);
  }, [meta.w, meta.h, camera, cameraMode, controlsRef]);

  // Disable OrbitControls left-click when paint tools are active or in FP mode
  // Free mode always gets full mouse controls regardless of active tool
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    if (cameraMode === "first_person") {
      controls.enabled = false;
    } else if (cameraMode === "free") {
      // Flythrough camera: OrbitControls disabled, FlythroughCamera handles input
      controls.enabled = false;
    } else {
      controls.enabled = true;
      // When paint tool active: disable left mouse rotate, keep middle/right for pan/zoom
      if (isPaintTool) {
        controls.mouseButtons = {
          LEFT: -1 as any, // Disable left click
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.PAN,
        };
      } else {
        controls.mouseButtons = {
          LEFT: THREE.MOUSE.ROTATE,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.PAN,
        };
      }
    }
  }, [isPaintTool, cameraMode, controlsRef]);

  return (
    <>
      {/* Lighting */}
      <ambientLight intensity={0.5} />
      <directionalLight
        position={[meta.w / 2, 15, meta.h / 2]}
        intensity={0.8}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
      />
      <hemisphereLight args={["#b1e1ff", "#1a1a2e", 0.3]} />

      {/* Ground + Grid + Terrain + Fog */}
      <GroundPlane w={meta.w} h={meta.h} mcpClient={mcpClient} />
      <TerrainCells w={meta.w} h={meta.h} />
      <GridFloor w={meta.w} h={meta.h} gridOn={gridOn} />
      <FogOverlay w={meta.w} h={meta.h} />
      <FogSideFaces w={meta.w} h={meta.h} />

      {/* Additional z-level ground planes and grids when showing all layers */}
      {zLevels.map((z) => (
        <group key={`zlayer-${z}`}>
          <mesh
            position={[
              meta.w * CELL_SIZE / 2,
              z * Z_LAYER_HEIGHT - 0.01,
              meta.h * CELL_SIZE / 2,
            ]}
            rotation={[-Math.PI / 2, 0, 0]}
          >
            <planeGeometry args={[meta.w * CELL_SIZE, meta.h * CELL_SIZE]} />
            <meshStandardMaterial color="#1a1a2e" transparent opacity={0.03} />
          </mesh>
          {gridOn && (
            <group position={[0, z * Z_LAYER_HEIGHT, 0]}>
              <GridFloor w={meta.w} h={meta.h} gridOn={gridOn} />
            </group>
          )}
        </group>
      ))}

      {/* Terrain stacking columns (implicit walls between z-levels) */}
      <TerrainStackColumns w={meta.w} h={meta.h} />

      {/* Blocked cells (InstancedMesh — single draw call) */}
      <BlockedCells />

      {/* Obstacles */}
      <ObstacleMeshes />

      {/* Pings */}
      <PingRings />

      {/* FX Effects */}
      <EffectMeshes />

      {/* FX Collision Detector */}
      <FxCollisionDetector />

      {/* Tokens — fog occlusion: player hides, DM dims */}
      {order.map((id) => {
        const token = byId[id];
        if (!token) return null;
        // Check fog at token cell — fog[i]==0 means hidden
        const fi = idx(token.pos.x, token.pos.y, token.pos.z, meta.w, meta.h);
        const fogHidden = fog.length > 0 && fi < fog.length && fog[fi] === 0;
        // Player mode: completely hide tokens in fog
        if (fogHidden && viewMode === "player") return null;
        return (
          <TokenMesh
            key={id}
            token={token}
            isSelected={id === selectedId}
            zSlice={zSlice}
            onSelect={onSelectToken}
            fogHidden={fogHidden}
          />
        );
      })}

      {/* Orbit Controls */}
      <OrbitControls
        ref={controlsRef}
        enableDamping
        dampingFactor={0.12}
        minDistance={2}
        maxDistance={maxCamDist}
        maxPolarAngle={Math.PI / 2 - 0.05}
        minPolarAngle={0.1}
        zoomSpeed={cameraSettings.orbitZoomSpeed}
        panSpeed={cameraSettings.orbitPanSpeed}
      />

      {/* Chase camera logic (orbit mode only) */}
      <ChaseCamera controlsRef={controlsRef} cameraMode={cameraMode} />

      {/* First-person camera */}
      <FirstPersonCamera active={cameraMode === "first_person"} mcpClient={mcpClient} />

      {/* Flythrough camera (free mode) */}
      <FlythroughCamera active={cameraMode === "free"} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

export const MapScene3D = forwardRef<MapScene3DHandle, MapScene3DProps>(
  function MapScene3D({ mcpClient }, ref) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const controlsRef = useRef<any>(null);
    const [cameraMode, setCameraModeLocal] = useState<CameraMode>("orbit");
    const storeCameraMode = useMap3dStore((s) => s.setCameraMode);

    // Wrapper that syncs local state + store
    const setCameraMode = useCallback((val: CameraMode | ((prev: CameraMode) => CameraMode)) => {
      setCameraModeLocal((prev) => {
        const next = typeof val === "function" ? val(prev) : val;
        storeCameraMode(next);
        return next;
      });
    }, [storeCameraMode]);

    useImperativeHandle(ref, () => ({
      zoomIn() {
        if (cameraMode === "first_person") return;
        const controls = controlsRef.current;
        if (!controls) return;
        const dir = new THREE.Vector3()
          .subVectors(controls.target, controls.object.position)
          .normalize();
        controls.object.position.addScaledVector(dir, 2);
        controls.update();
      },
      zoomOut() {
        if (cameraMode === "first_person") return;
        const controls = controlsRef.current;
        if (!controls) return;
        const dir = new THREE.Vector3()
          .subVectors(controls.target, controls.object.position)
          .normalize();
        controls.object.position.addScaledVector(dir, -2);
        controls.update();
      },
      resetCamera() {
        if (cameraMode === "first_person") {
          setCameraMode("orbit");
          return;
        }
        const controls = controlsRef.current;
        if (!controls) return;
        const target = controls.target.clone();
        controls.object.position.set(
          target.x + CAMERA_OFFSET.x,
          CAMERA_OFFSET.y,
          target.z + CAMERA_OFFSET.z
        );
        controls.update();
      },
      toggleCameraMode() {
        setCameraMode((prev) => {
          if (prev === "orbit") return "free";
          if (prev === "free") {
            const { selectedId, showToast } = useMap3dStore.getState();
            if (!selectedId) {
              showToast("warn", "Select a token first to enter first-person view");
              return "orbit";
            }
            return "first_person";
          }
          return "orbit"; // first_person → orbit
        });
      },
      focusToken() {
        if (cameraMode === "first_person") return;
        const controls = controlsRef.current;
        if (!controls) return;
        const { selectedId, byId, meta } = useMap3dStore.getState();
        const token = selectedId ? byId[selectedId] : null;
        const target = token
          ? new THREE.Vector3(
              token.pos.x * CELL_SIZE + CELL_SIZE / 2,
              token.pos.z * Z_LAYER_HEIGHT,
              token.pos.y * CELL_SIZE + CELL_SIZE / 2
            )
          : new THREE.Vector3(
              (meta.w * CELL_SIZE) / 2,
              0,
              (meta.h * CELL_SIZE) / 2
            );
        controls.target.copy(target);
        const offset = new THREE.Vector3(0, 6, 6);
        controls.object.position.copy(target).add(offset);
        controls.update();
      },
      topDown() {
        if (cameraMode === "first_person") return;
        const controls = controlsRef.current;
        if (!controls) return;
        const { meta } = useMap3dStore.getState();
        const cx = (meta.w * CELL_SIZE) / 2;
        const cz = (meta.h * CELL_SIZE) / 2;
        const height = Math.max(meta.w, meta.h) * CELL_SIZE * 0.9;
        controls.target.set(cx, 0, cz);
        controls.object.position.set(cx, height, cz + 0.01);
        controls.update();
      },
      panCamera(dx: number, dz: number) {
        if (cameraMode === "first_person") return;
        const controls = controlsRef.current;
        if (!controls) return;
        controls.target.x += dx;
        controls.target.z += dz;
        controls.object.position.x += dx;
        controls.object.position.z += dz;
        controls.update();
      },
    }));

    // Camera keyboard shortcuts: Ctrl+1=FP, Ctrl+2=top-down
    // (plain 1-5 reserved for FX tool shortcuts in MapToolbar)
    useEffect(() => {
      const onKey = (e: KeyboardEvent) => {
        const el = document.activeElement;
        if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) return;

        // Ctrl+1 for first-person toggle
        if (e.key === "1" && (e.ctrlKey || e.metaKey) && !e.altKey) {
          e.preventDefault();
          setCameraMode((prev) => {
            if (prev === "first_person") return "orbit";
            const { selectedId, showToast } = useMap3dStore.getState();
            if (!selectedId) {
              showToast("warn", "Select a token first to enter first-person view");
              return "orbit";
            }
            return "first_person";
          });
          return;
        }

        // Ctrl+3 for free camera toggle
        if (e.key === "3" && (e.ctrlKey || e.metaKey) && !e.altKey) {
          e.preventDefault();
          setCameraMode((prev) => prev === "free" ? "orbit" : "free");
          return;
        }

        // Ctrl+2 for top-down view
        if (e.key === "2" && (e.ctrlKey || e.metaKey) && !e.altKey) {
          e.preventDefault();
          const controls = controlsRef.current;
          if (!controls || cameraMode === "first_person") return;
          const { meta } = useMap3dStore.getState();
          const cx = (meta.w * CELL_SIZE) / 2;
          const cz = (meta.h * CELL_SIZE) / 2;
          const height = Math.max(meta.w, meta.h) * CELL_SIZE * 0.9;
          controls.target.set(cx, 0, cz);
          controls.object.position.set(cx, height, cz + 0.01);
          controls.update();
          return;
        }

        // F = Focus on selected token (or map center)
        if (e.key.toLowerCase() === "f" && !e.ctrlKey && !e.metaKey && !e.altKey) {
          if (cameraMode === "first_person") return;
          const controls = controlsRef.current;
          if (!controls) return;
          const { selectedId, byId, meta } = useMap3dStore.getState();
          const token = selectedId ? byId[selectedId] : null;
          const target = token
            ? new THREE.Vector3(
                token.pos.x * CELL_SIZE + CELL_SIZE / 2,
                token.pos.z * Z_LAYER_HEIGHT,
                token.pos.y * CELL_SIZE + CELL_SIZE / 2
              )
            : new THREE.Vector3(
                (meta.w * CELL_SIZE) / 2,
                0,
                (meta.h * CELL_SIZE) / 2
              );
          controls.target.copy(target);
          const offset = new THREE.Vector3(0, 6, 6);
          controls.object.position.copy(target).add(offset);
          controls.update();
          return;
        }

        // Escape = exit first-person mode
        if (e.key === "Escape" && cameraMode === "first_person") {
          setCameraMode("orbit");
          return;
        }
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [cameraMode]);

    return (
      <div className="w-full h-full relative">
        <Canvas
          shadows
          camera={{
            fov: 50,
            near: 0.1,
            far: 5000,
            position: [10, 8, 15],
          }}
          style={{ background: "#0f0f19" }}
          onPointerMissed={() => {
            useMap3dStore.getState().selectToken(null);
          }}
        >
          <SceneContent
            mcpClient={mcpClient}
            controlsRef={controlsRef}
            cameraMode={cameraMode}
          />
        </Canvas>

        {/* Camera mode indicator */}
        {cameraMode === "first_person" && (
          <div
            className="absolute top-2 left-1/2 -translate-x-1/2 z-10"
            style={{
              background: "rgba(10, 10, 20, 0.85)",
              backdropFilter: "blur(8px)",
              border: "1px solid rgba(96,165,250,0.3)",
              borderRadius: 6,
              padding: "4px 12px",
              color: "#60a5fa",
              fontSize: 12,
              fontFamily: "system-ui, sans-serif",
            }}
          >
            First Person (WASD + Mouse) &mdash; click to lock, press 1 or Esc to exit
          </div>
        )}
        {cameraMode === "free" && (
          <div
            className="absolute top-2 left-1/2 -translate-x-1/2 z-10"
            style={{
              background: "rgba(10, 10, 20, 0.85)",
              backdropFilter: "blur(8px)",
              border: "1px solid rgba(74,222,128,0.3)",
              borderRadius: 6,
              padding: "4px 12px",
              color: "#4ade80",
              fontSize: 12,
              fontFamily: "system-ui, sans-serif",
            }}
          >
            Free Camera (Pan/Zoom/Orbit) &mdash; Ctrl+3 to exit
          </div>
        )}
      </div>
    );
  }
);
