/**
 * MapPerfPanel — Debug panel showing live map performance statistics.
 *
 * Requests stats from the server via REQUEST_PERF_STATS intent on mount
 * and every 5 seconds while visible. Displays terrain/fog memory, sparsity,
 * snapshot size, encoding format, entity counts, and session info.
 *
 * Toggle: Ctrl+Shift+P or the gear icon in MapTopbar.
 */

import { useState, useEffect, useRef, useCallback } from "react";
import type { McpClient } from "../lib/mcpClient.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface PerfStats {
  mapDims: { w: number; h: number; d: number };
  totalVolume: number;
  terrainBytes: number;
  fogBytes: number;
  blockedCellsBytes: number;
  terrainNonZeroCount: number;
  fogRevealedCount: number;
  terrainSparsity: number;
  fogSparsity: number;
  tokenCount: number;
  obstacleCount: number;
  isChunkedThreshold: boolean;
  snapshotSizeBytes: number;
  activeEffects: number;
  sessionCount: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fmtPct(ratio: number): string {
  return `${(ratio * 100).toFixed(1)}%`;
}

function fmtDims(d: { w: number; h: number; d: number }): string {
  return `${d.w} x ${d.h} x ${d.d}`;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function MapPerfPanel({ mcpClient }: { mcpClient: McpClient | null }) {
  const [stats, setStats] = useState<PerfStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchStats = useCallback(async () => {
    if (!mcpClient) return;
    setLoading(true);
    try {
      const { promise } = mcpClient.sendIntent("REQUEST_PERF_STATS", {});
      const ack = await promise;
      if (ack.accepted && (ack as any).perfStats) {
        setStats((ack as any).perfStats as PerfStats);
        setError(null);
      } else {
        setError("Server rejected perf stats request");
      }
    } catch (err: any) {
      setError(err.message ?? "Failed to fetch stats");
    } finally {
      setLoading(false);
    }
  }, [mcpClient]);

  useEffect(() => {
    fetchStats();
    intervalRef.current = setInterval(fetchStats, 5000);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [fetchStats]);

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  const panelStyle: React.CSSProperties = {
    position: "absolute",
    bottom: 8,
    left: 8,
    zIndex: 50,
    background: "rgba(10, 10, 20, 0.92)",
    border: "1px solid rgba(96, 165, 250, 0.25)",
    borderRadius: 8,
    padding: "10px 14px",
    fontFamily: "ui-monospace, 'Cascadia Code', 'Fira Code', monospace",
    fontSize: 11,
    lineHeight: 1.6,
    color: "rgba(255, 255, 255, 0.75)",
    minWidth: 260,
    maxWidth: 320,
    backdropFilter: "blur(8px)",
    pointerEvents: "auto",
  };

  const headingStyle: React.CSSProperties = {
    fontSize: 12,
    fontWeight: 600,
    color: "#60a5fa",
    marginBottom: 4,
    letterSpacing: "0.05em",
    textTransform: "uppercase",
  };

  const sectionStyle: React.CSSProperties = {
    marginBottom: 8,
    paddingBottom: 6,
    borderBottom: "1px solid rgba(255,255,255,0.06)",
  };

  const rowStyle: React.CSSProperties = {
    display: "flex",
    justifyContent: "space-between",
    gap: 8,
  };

  const labelStyle: React.CSSProperties = {
    color: "rgba(255,255,255,0.5)",
  };

  const valueStyle: React.CSSProperties = {
    color: "rgba(255,255,255,0.85)",
    textAlign: "right",
  };

  const tagStyle = (active: boolean): React.CSSProperties => ({
    display: "inline-block",
    padding: "1px 6px",
    borderRadius: 4,
    fontSize: 10,
    fontWeight: 600,
    background: active ? "rgba(52, 211, 153, 0.15)" : "rgba(250, 204, 21, 0.15)",
    color: active ? "#34d399" : "#facc15",
    border: `1px solid ${active ? "rgba(52, 211, 153, 0.3)" : "rgba(250, 204, 21, 0.3)"}`,
  });

  if (error && !stats) {
    return (
      <div style={panelStyle}>
        <div style={headingStyle}>Map Perf</div>
        <div style={{ color: "#f87171" }}>{error}</div>
      </div>
    );
  }

  if (!stats) {
    return (
      <div style={panelStyle}>
        <div style={headingStyle}>Map Perf</div>
        <div style={{ color: "rgba(255,255,255,0.4)" }}>Loading...</div>
      </div>
    );
  }

  const totalMemory = stats.terrainBytes + stats.fogBytes + stats.blockedCellsBytes;

  return (
    <div style={panelStyle}>
      <div style={{ ...headingStyle, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span>Map Perf</span>
        {loading && <span style={{ fontSize: 9, color: "rgba(255,255,255,0.3)" }}>...</span>}
      </div>

      {/* Map dimensions */}
      <div style={sectionStyle}>
        <div style={rowStyle}>
          <span style={labelStyle}>Dimensions</span>
          <span style={valueStyle}>{fmtDims(stats.mapDims)}</span>
        </div>
        <div style={rowStyle}>
          <span style={labelStyle}>Volume</span>
          <span style={valueStyle}>{stats.totalVolume.toLocaleString()} cells</span>
        </div>
        <div style={rowStyle}>
          <span style={labelStyle}>Format</span>
          <span style={valueStyle}>
            <span style={tagStyle(stats.isChunkedThreshold)}>
              {stats.isChunkedThreshold ? "CHUNKED" : "DENSE"}
            </span>
          </span>
        </div>
      </div>

      {/* Memory */}
      <div style={sectionStyle}>
        <div style={rowStyle}>
          <span style={labelStyle}>Terrain RAM</span>
          <span style={valueStyle}>{fmtBytes(stats.terrainBytes)}</span>
        </div>
        <div style={rowStyle}>
          <span style={labelStyle}>Fog RAM</span>
          <span style={valueStyle}>{fmtBytes(stats.fogBytes)}</span>
        </div>
        <div style={rowStyle}>
          <span style={labelStyle}>Blocked RAM</span>
          <span style={valueStyle}>{fmtBytes(stats.blockedCellsBytes)}</span>
        </div>
        <div style={{ ...rowStyle, fontWeight: 600 }}>
          <span style={labelStyle}>Total RAM</span>
          <span style={valueStyle}>{fmtBytes(totalMemory)}</span>
        </div>
      </div>

      {/* Sparsity */}
      <div style={sectionStyle}>
        <div style={rowStyle}>
          <span style={labelStyle}>Terrain sparsity</span>
          <span style={valueStyle}>{fmtPct(stats.terrainSparsity)}</span>
        </div>
        <div style={rowStyle}>
          <span style={labelStyle}>Terrain painted</span>
          <span style={valueStyle}>{stats.terrainNonZeroCount.toLocaleString()}</span>
        </div>
        <div style={rowStyle}>
          <span style={labelStyle}>Fog sparsity</span>
          <span style={valueStyle}>{fmtPct(stats.fogSparsity)}</span>
        </div>
        <div style={rowStyle}>
          <span style={labelStyle}>Fog revealed</span>
          <span style={valueStyle}>{stats.fogRevealedCount.toLocaleString()}</span>
        </div>
      </div>

      {/* Network */}
      <div style={sectionStyle}>
        <div style={rowStyle}>
          <span style={labelStyle}>Snapshot size</span>
          <span style={valueStyle}>{fmtBytes(stats.snapshotSizeBytes)}</span>
        </div>
      </div>

      {/* Entities */}
      <div style={{ ...sectionStyle, borderBottom: "none", marginBottom: 0, paddingBottom: 0 }}>
        <div style={rowStyle}>
          <span style={labelStyle}>Tokens</span>
          <span style={valueStyle}>{stats.tokenCount}</span>
        </div>
        <div style={rowStyle}>
          <span style={labelStyle}>Obstacles</span>
          <span style={valueStyle}>{stats.obstacleCount}</span>
        </div>
        <div style={rowStyle}>
          <span style={labelStyle}>Active FX</span>
          <span style={valueStyle}>{stats.activeEffects}</span>
        </div>
        <div style={rowStyle}>
          <span style={labelStyle}>Sessions</span>
          <span style={valueStyle}>{stats.sessionCount}</span>
        </div>
      </div>
    </div>
  );
}
