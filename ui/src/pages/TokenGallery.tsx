/**
 * TokenGallery — Dev page rendering all token shapes in a grid.
 *
 * Access via: /#gallery in the browser URL.
 *
 * Shows every canonical shape on a consistent background with uniform lighting.
 * Useful for visual verification that all shapes render correctly,
 * no missing meshes, and proportions are consistent.
 */

import { Canvas } from "@react-three/fiber";
import { OrbitControls, Text } from "@react-three/drei";
import { TOKEN_SHAPES } from "../store/map3dStore.js";
import type { TokenShape } from "../store/map3dStore.js";
import { BasePuck, TokenCrest } from "../lib/tokens/tokenMeshFactory.js";
import { SHAPE_GROUPS, shapeLabel } from "../lib/tokens/tokenShapes.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const TOKEN_RADIUS = 0.35;
const TOKEN_HEIGHT = 0.8;
const COLS = 8;
const SPACING = 2.2;
const TOKEN_COLOR = "#3b82f6";

// ---------------------------------------------------------------------------
// Single token preview cell
// ---------------------------------------------------------------------------

function GalleryToken({ shape, col, row }: { shape: TokenShape; col: number; row: number }) {
  const x = col * SPACING;
  const z = row * SPACING;
  return (
    <group position={[x, 0, z]}>
      <BasePuck r={TOKEN_RADIUS} h={TOKEN_HEIGHT} color={TOKEN_COLOR} selected={false} />
      <TokenCrest shape={shape} r={TOKEN_RADIUS} h={TOKEN_HEIGHT} color={TOKEN_COLOR} selected={false} />
      <Text
        position={[0, TOKEN_HEIGHT * 0.8, 0]}
        fontSize={0.12}
        color="white"
        anchorX="center"
        anchorY="bottom"
        outlineWidth={0.02}
        outlineColor="#000000"
      >
        {shapeLabel(shape)}
      </Text>
      <Text
        position={[0, TOKEN_HEIGHT * 0.65, 0]}
        fontSize={0.08}
        color="rgba(255,255,255,0.4)"
        anchorX="center"
        anchorY="bottom"
      >
        {shape}
      </Text>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Gallery Scene
// ---------------------------------------------------------------------------

function GalleryScene() {
  let idx = 0;
  return (
    <>
      <ambientLight intensity={0.6} />
      <directionalLight position={[10, 15, 10]} intensity={0.8} castShadow />
      <directionalLight position={[-5, 10, -5]} intensity={0.3} />

      {SHAPE_GROUPS.map((group) => {
        const groupStartIdx = idx;
        const groupStartRow = Math.floor(groupStartIdx / COLS);
        const tokens = group.shapes.map((shape) => {
          const col = idx % COLS;
          const row = Math.floor(idx / COLS);
          idx++;
          return <GalleryToken key={shape} shape={shape} col={col} row={row} />;
        });
        // Group header label
        const headerRow = groupStartRow;
        return (
          <group key={group.label}>
            <Text
              position={[-1.5, 0.5, headerRow * SPACING]}
              fontSize={0.18}
              color="#fbbf24"
              anchorX="right"
              anchorY="middle"
              fontWeight={700}
            >
              {group.label}
            </Text>
            {tokens}
          </group>
        );
      })}

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[(COLS / 2) * SPACING - SPACING / 2, -0.5, (Math.ceil(TOKEN_SHAPES.length / COLS) / 2) * SPACING]}>
        <planeGeometry args={[COLS * SPACING + 4, Math.ceil(TOKEN_SHAPES.length / COLS) * SPACING + 4]} />
        <meshStandardMaterial color="#1a1a2e" />
      </mesh>

      <OrbitControls
        target={[(COLS / 2) * SPACING - SPACING / 2, 0, (Math.ceil(TOKEN_SHAPES.length / COLS) / 2) * SPACING]}
        maxPolarAngle={Math.PI / 2}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Page Component
// ---------------------------------------------------------------------------

export function TokenGallery() {
  return (
    <div style={{ width: "100vw", height: "100vh", background: "#0a0a1a" }}>
      {/* Header bar */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          zIndex: 10,
          padding: "8px 16px",
          background: "rgba(10,10,26,0.9)",
          borderBottom: "1px solid rgba(255,255,255,0.1)",
          display: "flex",
          alignItems: "center",
          gap: 16,
        }}
      >
        <a
          href="/"
          style={{ color: "#60a5fa", fontSize: 12, textDecoration: "none" }}
        >
          Back to Map
        </a>
        <span style={{ color: "rgba(255,255,255,0.7)", fontSize: 14, fontWeight: 600 }}>
          Token Shape Gallery
        </span>
        <span style={{ color: "rgba(255,255,255,0.35)", fontSize: 11 }}>
          {TOKEN_SHAPES.length} shapes across {SHAPE_GROUPS.length} groups
        </span>
      </div>

      <Canvas
        shadows
        camera={{ position: [8, 10, 12], fov: 50 }}
        style={{ width: "100%", height: "100%" }}
      >
        <GalleryScene />
      </Canvas>
    </div>
  );
}
