/**
 * MapTopbar — Top bar for the map MVP UI.
 *
 * Controls: zoom in/out/reset, grid toggle, Z-slice selector, connection status.
 */

import { useMap3dStore, type ConnectionStatus } from "../store/map3dStore.js";
import type { MapScene3DHandle } from "./MapScene3D.js";

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface MapTopbarProps {
  canvasRef: React.RefObject<MapScene3DHandle | null>;
}

// ---------------------------------------------------------------------------
// Status dot color mapping
// ---------------------------------------------------------------------------

const STATUS_COLORS: Record<ConnectionStatus, string> = {
  connected: "#4ade80",
  connecting: "#facc15",
  reconnecting: "#facc15",
  disconnected: "#6b7280",
  error: "#f87171",
};

const STATUS_LABELS: Record<ConnectionStatus, string> = {
  connected: "Connected",
  connecting: "Connecting...",
  reconnecting: "Reconnecting...",
  disconnected: "Disconnected",
  error: "Error",
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function MapTopbar({ canvasRef }: MapTopbarProps) {
  const gridOn = useMap3dStore((s) => s.gridOn);
  const toggleGrid = useMap3dStore((s) => s.toggleGrid);
  const cellSizePx = useMap3dStore((s) => s.cellSizePx);
  const setCellSize = useMap3dStore((s) => s.setCellSize);
  const zSlice = useMap3dStore((s) => s.zSlice);
  const setZ = useMap3dStore((s) => s.setZ);
  const meta = useMap3dStore((s) => s.meta);
  const connectionStatus = useMap3dStore((s) => s.connectionStatus);
  const showAllLayers = useMap3dStore((s) => s.showAllLayers);
  const toggleAllLayers = useMap3dStore((s) => s.toggleAllLayers);

  const zOptions = [];
  for (let i = 0; i < meta.d; i++) {
    zOptions.push(i);
  }

  return (
    <div
      className="flex items-center gap-2 px-3 shrink-0"
      style={{
        height: 40,
        background: "rgba(15, 15, 25, 0.95)",
        borderBottom: "1px solid rgba(255,255,255,0.08)",
        fontFamily: "system-ui, -apple-system, sans-serif",
        fontSize: 13,
        color: "rgba(255,255,255,0.85)",
      }}
    >
      {/* Zoom controls */}
      <div className="flex items-center gap-1">
        <button
          onClick={() => canvasRef.current?.zoomOut()}
          className="px-2 py-1 rounded hover:bg-white/10 transition-colors"
          title="Zoom out"
        >
          −
        </button>
        <button
          onClick={() => canvasRef.current?.resetCamera()}
          className="px-2 py-1 rounded hover:bg-white/10 transition-colors text-xs"
          title="Reset zoom"
          style={{ color: "rgba(255,255,255,0.5)" }}
        >
          1:1
        </button>
        <button
          onClick={() => canvasRef.current?.zoomIn()}
          className="px-2 py-1 rounded hover:bg-white/10 transition-colors"
          title="Zoom in"
        >
          +
        </button>
      </div>

      {/* Separator */}
      <div style={{ width: 1, height: 20, background: "rgba(255,255,255,0.1)" }} />

      {/* Camera tools */}
      <div className="flex items-center gap-1">
        <button
          onClick={() => canvasRef.current?.focusToken()}
          className="px-2 py-1 rounded hover:bg-white/10 transition-colors"
          style={{ fontSize: 11, color: "rgba(255,255,255,0.5)" }}
          title="Focus on selected token (F)"
        >
          Focus
        </button>
        <button
          onClick={() => canvasRef.current?.topDown()}
          className="px-2 py-1 rounded hover:bg-white/10 transition-colors"
          style={{ fontSize: 11, color: "rgba(255,255,255,0.5)" }}
          title="Top-down view (2)"
        >
          Top
        </button>
      </div>

      {/* Separator */}
      <div style={{ width: 1, height: 20, background: "rgba(255,255,255,0.1)" }} />

      {/* Grid toggle */}
      <button
        onClick={toggleGrid}
        className="px-2 py-1 rounded transition-colors"
        style={{
          background: gridOn ? "rgba(96,165,250,0.2)" : "transparent",
          color: gridOn ? "#60a5fa" : "rgba(255,255,255,0.5)",
        }}
        title="Toggle grid"
      >
        Grid
      </button>

      {/* Separator */}
      <div style={{ width: 1, height: 20, background: "rgba(255,255,255,0.1)" }} />

      {/* First-person camera toggle */}
      <button
        onClick={() => canvasRef.current?.toggleCameraMode()}
        className="px-2 py-1 rounded transition-colors"
        style={{
          background: "transparent",
          color: "rgba(255,255,255,0.5)",
        }}
        title="Toggle first-person camera (1)"
      >
        FP
      </button>

      {/* All Layers toggle */}
      <button
        onClick={toggleAllLayers}
        className="px-2 py-1 rounded transition-colors"
        style={{
          background: showAllLayers ? "rgba(96,165,250,0.2)" : "transparent",
          color: showAllLayers ? "#60a5fa" : "rgba(255,255,255,0.5)",
        }}
        title="Show all Z-layers simultaneously"
      >
        All Z
      </button>

      {/* Separator */}
      <div style={{ width: 1, height: 20, background: "rgba(255,255,255,0.1)" }} />

      {/* Map dimensions display */}
      <span
        style={{ color: "rgba(255,255,255,0.4)", fontSize: 11, fontFamily: "monospace" }}
        title="Map dimensions (use /resize w h d to change)"
      >
        {meta.w}x{meta.h}x{meta.d}
      </span>

      {/* Separator */}
      <div style={{ width: 1, height: 20, background: "rgba(255,255,255,0.1)" }} />

      {/* Cell size controls */}
      <div className="flex items-center gap-1">
        <span style={{ color: "rgba(255,255,255,0.5)", fontSize: 11 }}>Cell:</span>
        <button
          onClick={() => setCellSize(cellSizePx - 10)}
          className="px-1 py-0.5 rounded hover:bg-white/10 transition-colors"
          style={{ fontSize: 12, color: "rgba(255,255,255,0.6)" }}
          title="Decrease cell size"
        >
          -
        </button>
        <span style={{ fontSize: 11, fontFamily: "monospace", color: "rgba(255,255,255,0.6)", minWidth: 28, textAlign: "center" }}>
          {cellSizePx}
        </span>
        <button
          onClick={() => setCellSize(cellSizePx + 10)}
          className="px-1 py-0.5 rounded hover:bg-white/10 transition-colors"
          style={{ fontSize: 12, color: "rgba(255,255,255,0.6)" }}
          title="Increase cell size"
        >
          +
        </button>
      </div>

      {/* Separator */}
      <div style={{ width: 1, height: 20, background: "rgba(255,255,255,0.1)" }} />

      {/* Z-slice selector */}
      {meta.d > 1 && (
        <div className="flex items-center gap-1">
          <span style={{ color: "rgba(255,255,255,0.5)", fontSize: 12 }}>Z:</span>
          <select
            value={zSlice}
            onChange={(e) => setZ(Number(e.target.value))}
            className="bg-transparent border border-white/10 rounded px-1 py-0.5 text-xs outline-none"
            style={{ color: "rgba(255,255,255,0.85)" }}
          >
            {zOptions.map((z) => (
              <option key={z} value={z} style={{ background: "#1a1a2e" }}>
                {z}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Spacer */}
      <div className="flex-1" />

      {/* Connection status */}
      <div className="flex items-center gap-2">
        <div
          className="rounded-full"
          style={{
            width: 8,
            height: 8,
            background: STATUS_COLORS[connectionStatus],
            boxShadow: connectionStatus === "connected"
              ? "0 0 6px rgba(74,222,128,0.5)"
              : "none",
          }}
        />
        <span style={{ color: "rgba(255,255,255,0.5)", fontSize: 12 }}>
          {STATUS_LABELS[connectionStatus]}
        </span>
      </div>
    </div>
  );
}
