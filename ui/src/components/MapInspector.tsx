/**
 * MapInspector — Right-side panel with context-sensitive controls.
 *
 * Shows different content based on the active tool:
 *   - select: selected token details (name, color, position, fly toggle)
 *   - terrain: terrain type palette (click to choose paint type)
 *   - fog: reveal/hide toggle
 *   - obstacle_add: obstacle count + default size
 *   - default: general map info
 */

import { useCallback, useRef, useState } from "react";
import { useMap3dStore, TOKEN_SHAPES } from "../store/map3dStore.js";
import type { MapToken, Vec3, TokenShape } from "../store/map3dStore.js";
import { TERRAIN_COLORS, TERRAIN_LABELS } from "./MapCanvas3D.js";
import type { McpClient } from "../lib/mcpClient.js";
import { TokenShapeDropdown } from "./TokenShapeDropdown.js";
import { MapMenu } from "./MapMenu.js";
import { TERRAIN_PRESETS, PRESET_CATEGORIES, PRESET_CATEGORY_LABELS, expandPreset, getRotatedDimensions } from "../lib/terrainPresets.js";
import type { TerrainPreset, PresetCategory } from "../lib/terrainPresets.js";
import { DEFAULT_CAMERA_SETTINGS } from "../store/map3dStore.js";
import type { CameraSettings } from "../store/map3dStore.js";

// ---------------------------------------------------------------------------
// Size categories (D&D 5e)
// ---------------------------------------------------------------------------

const SIZE_CATEGORIES: { label: string; ft: number }[] = [
  { label: "Tiny", ft: 2.5 },
  { label: "Small", ft: 5 },
  { label: "Medium", ft: 5 },
  { label: "Large", ft: 10 },
  { label: "Huge", ft: 15 },
  { label: "Gargantuan", ft: 20 },
];

function sizeFtToLabel(ft: number): string {
  if (ft <= 2.5) return "Tiny";
  if (ft <= 5) return "Medium";
  if (ft <= 10) return "Large";
  if (ft <= 15) return "Huge";
  return "Gargantuan";
}

function euclideanDist(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface MapInspectorProps {
  mcpClient: McpClient | null;
}

// ---------------------------------------------------------------------------
// Small section header
// ---------------------------------------------------------------------------

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        fontSize: 11,
        fontWeight: 600,
        color: "rgba(255,255,255,0.4)",
        marginBottom: 4,
      }}
    >
      {children}
    </div>
  );
}

function Separator() {
  return <div style={{ height: 1, background: "rgba(255,255,255,0.06)" }} />;
}

// ---------------------------------------------------------------------------
// Token sub-panel
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Token Size Selector — dropdown + custom input for selected token
// ---------------------------------------------------------------------------

function TokenSizeSelector({ token, mcpClient }: { token: MapToken; mcpClient: McpClient | null }) {
  const showToast = useMap3dStore((s) => s.showToast);
  const [customInput, setCustomInput] = useState("");

  const currentFt = token.sizeFt ?? 5;

  const setSize = useCallback((ft: number) => {
    if (!mcpClient) {
      useMap3dStore.getState().applyPatch([
        { op: "replace", path: `/tokens/${token.id}/sizeFt`, value: ft },
      ]);
      return;
    }
    const { opId, promise } = mcpClient.sendIntent("SET_TOKEN_SIZE", {
      id: token.id,
      sizeFt: ft,
    });
    if (!opId) {
      promise.catch((err: Error) => showToast("error", err.message));
      return;
    }
    promise.then((ack) => {
      if (!ack.accepted) showToast("error", `Size rejected: ${ack.reason ?? "unknown"}`);
    }).catch((err: Error) => showToast("error", err.message));
  }, [token.id, mcpClient, showToast]);

  const handleCustomSubmit = useCallback(() => {
    const val = parseFloat(customInput);
    if (isNaN(val) || val <= 0) return;
    // Round up to nearest 5 (or 2.5 for tiny)
    const rounded = val <= 2.5 ? 2.5 : Math.ceil(val / 5) * 5;
    setSize(rounded);
    setCustomInput("");
  }, [customInput, setSize]);

  return (
    <div>
      <SectionLabel>Size ({currentFt} ft — {sizeFtToLabel(currentFt)})</SectionLabel>
      <div className="flex flex-wrap gap-1 mb-2">
        {SIZE_CATEGORIES.map((cat) => {
          const isActive = currentFt === cat.ft && sizeFtToLabel(currentFt) === cat.label;
          return (
            <button
              key={cat.label}
              onClick={() => setSize(cat.ft)}
              className="rounded px-1.5 py-0.5 transition-colors"
              style={{
                fontSize: 10,
                background: isActive ? "rgba(96,165,250,0.2)" : "rgba(255,255,255,0.05)",
                color: isActive ? "#60a5fa" : "rgba(255,255,255,0.5)",
                border: isActive ? "1px solid rgba(96,165,250,0.3)" : "1px solid rgba(255,255,255,0.1)",
              }}
            >
              {cat.label}
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-1">
        <input
          type="number"
          value={customInput}
          onChange={(e) => setCustomInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") handleCustomSubmit(); }}
          placeholder="ft"
          className="rounded"
          style={{
            width: 48, fontSize: 11, padding: "2px 4px",
            background: "rgba(255,255,255,0.05)",
            border: "1px solid rgba(255,255,255,0.1)",
            color: "rgba(255,255,255,0.8)",
          }}
        />
        <button
          onClick={handleCustomSubmit}
          className="rounded px-2 py-0.5 transition-colors"
          style={{
            fontSize: 10,
            background: "rgba(255,255,255,0.05)",
            border: "1px solid rgba(255,255,255,0.1)",
            color: "rgba(255,255,255,0.5)",
          }}
        >
          Set
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Token sub-panel — selected token details + fly + size + jump
// ---------------------------------------------------------------------------

function TokenPanel({ mcpClient }: { mcpClient: McpClient | null }) {
  const selectedId = useMap3dStore((s) => s.selectedId);
  const byId = useMap3dStore((s) => s.byId);
  const showToast = useMap3dStore((s) => s.showToast);
  const selectToken = useMap3dStore((s) => s.selectToken);
  const token = selectedId ? byId[selectedId] ?? null : null;

  const toggleFly = useCallback(() => {
    if (!token) return;
    const newFly = !token.fly;

    if (!mcpClient) {
      useMap3dStore.getState().applyPatch([
        { op: "replace", path: `/tokens/${token.id}/fly`, value: newFly },
      ]);
      return;
    }

    const { opId, promise } = mcpClient.sendIntent("SET_TOKEN_FLY", {
      id: token.id,
      fly: newFly,
    });

    if (!opId) {
      promise.catch((err: Error) => showToast("error", err.message));
      return;
    }

    promise
      .then((ack) => {
        if (!ack.accepted) {
          useMap3dStore.getState().showToast("error", `Fly rejected: ${ack.reason ?? "unknown"}`);
        }
      })
      .catch((err: Error) => {
        useMap3dStore.getState().showToast("error", `Fly failed: ${err.message}`);
      });
  }, [token, mcpClient, showToast]);

  const deleteToken = useCallback(() => {
    if (!token) return;
    const tokenName = token.name;
    const tokenId = token.id;

    // Deselect before deleting
    selectToken(null);

    if (!mcpClient) {
      useMap3dStore.getState().applyPatch([
        { op: "remove", path: `/tokens/${tokenId}` },
      ]);
      showToast("info", `Deleted ${tokenName}`);
      return;
    }

    const { opId, promise } = mcpClient.sendIntent("DELETE_TOKEN", { id: tokenId });
    if (!opId) {
      promise.catch((err: Error) => showToast("error", err.message));
      return;
    }
    promise.then((ack) => {
      if (ack.accepted) {
        showToast("info", `Deleted ${tokenName}`);
      } else {
        showToast("error", `Delete rejected: ${ack.reason ?? "unknown"}`);
      }
    }).catch((err: Error) => showToast("error", err.message));
  }, [token, mcpClient, showToast, selectToken]);

  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState("");
  const [isEditingName, setIsEditingName] = useState(false);

  const updateToken = useCallback((updates: { name?: string; color?: string; shape?: TokenShape }) => {
    if (!token) return;
    if (mcpClient) {
      mcpClient.sendIntent("UPDATE_TOKEN", { id: token.id, ...updates });
    } else {
      const patches: any[] = [];
      if (updates.name !== undefined) patches.push({ op: "replace", path: `/tokens/${token.id}/name`, value: updates.name });
      if (updates.color !== undefined) patches.push({ op: "replace", path: `/tokens/${token.id}/color`, value: updates.color });
      if (updates.shape !== undefined) patches.push({ op: "replace", path: `/tokens/${token.id}/shape`, value: updates.shape });
      if (patches.length > 0) useMap3dStore.getState().applyPatch(patches);
    }
  }, [token, mcpClient]);

  if (!token) {
    return null;
  }

  return (
    <div className="flex flex-col gap-3 p-3">
      <SectionLabel>Selected Token</SectionLabel>
      <div className="flex items-center gap-2">
        <label
          className="rounded-full shrink-0 cursor-pointer"
          style={{
            width: 24,
            height: 24,
            background: token.color,
            border: "2px solid rgba(255,255,255,0.2)",
            position: "relative",
          }}
          title="Change color"
        >
          <input
            type="color"
            value={editColor || token.color}
            onChange={(e) => setEditColor(e.target.value)}
            onBlur={() => {
              if (editColor && editColor !== token.color) updateToken({ color: editColor });
              setEditColor("");
            }}
            style={{ opacity: 0, position: "absolute", width: "100%", height: "100%", cursor: "pointer" }}
          />
        </label>
        <div className="flex flex-col min-w-0 flex-1">
          {isEditingName ? (
            <input
              autoFocus
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              onBlur={() => {
                if (editName.trim() && editName !== token.name) updateToken({ name: editName.trim() });
                setIsEditingName(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                if (e.key === "Escape") { setIsEditingName(false); setEditName(""); }
              }}
              className="rounded px-1"
              style={{
                fontSize: 12, background: "rgba(255,255,255,0.08)",
                border: "1px solid rgba(96,165,250,0.3)", color: "rgba(255,255,255,0.9)",
                outline: "none", width: "100%",
              }}
            />
          ) : (
            <span
              className="truncate font-medium cursor-pointer"
              onClick={() => { setEditName(token.name); setIsEditingName(true); }}
              title="Click to rename"
            >
              {token.name}
            </span>
          )}
          <span style={{ fontSize: 10, color: "rgba(255,255,255,0.3)" }}>
            {token.id.slice(0, 8)}
          </span>
        </div>
      </div>

      <Separator />

      <div>
        <SectionLabel>Shape</SectionLabel>
        <TokenShapeDropdown
          value={(token.shape ?? "cylinder") as TokenShape}
          onChange={(s) => updateToken({ shape: s })}
        />
      </div>

      <Separator />

      <div>
        <SectionLabel>Position</SectionLabel>
        <div className="flex gap-2" style={{ fontSize: 12, fontFamily: "monospace" }}>
          {(["x", "y", "z"] as const).map((axis) => (
            <div key={axis} className="flex flex-col items-center">
              <span style={{ color: "rgba(255,255,255,0.35)", fontSize: 10 }}>{axis.toUpperCase()}</span>
              <span>{token.pos[axis]}</span>
            </div>
          ))}
        </div>
      </div>

      <Separator />

      <TokenSizeSelector token={token} mcpClient={mcpClient} />

      <Separator />

      <div className="flex items-center justify-between">
        <span style={{ fontSize: 12 }}>Fly</span>
        <button
          onClick={toggleFly}
          className="relative rounded-full transition-colors"
          style={{
            width: 36,
            height: 20,
            background: token.fly ? "rgba(96,165,250,0.5)" : "rgba(255,255,255,0.1)",
            border: "1px solid",
            borderColor: token.fly ? "rgba(96,165,250,0.6)" : "rgba(255,255,255,0.15)",
          }}
          title={token.fly ? "Disable fly" : "Enable fly"}
        >
          <div
            className="absolute top-0.5 rounded-full transition-all"
            style={{
              width: 14,
              height: 14,
              background: token.fly ? "#60a5fa" : "rgba(255,255,255,0.4)",
              left: token.fly ? 18 : 2,
            }}
          />
        </button>
      </div>

      <Separator />

      <TokenJumpControl token={token} mcpClient={mcpClient} />

      <Separator />

      <button
        onClick={deleteToken}
        className="rounded px-2 py-1.5 transition-colors w-full"
        style={{
          fontSize: 11,
          background: "rgba(248,113,113,0.1)",
          color: "#f87171",
          border: "1px solid rgba(248,113,113,0.2)",
        }}
      >
        Delete Token
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Token List — always visible, shows all tokens with coordinates
// Clicking selects when nothing selected; shows distance when one is selected
// ---------------------------------------------------------------------------

function TokenListPanel() {
  const byId = useMap3dStore((s) => s.byId);
  const order = useMap3dStore((s) => s.order);
  const selectedId = useMap3dStore((s) => s.selectedId);
  const selectToken = useMap3dStore((s) => s.selectToken);
  const [distanceInfo, setDistanceInfo] = useState<string | null>(null);

  const selectedToken = selectedId ? byId[selectedId] ?? null : null;

  const handleTokenClick = useCallback((id: string) => {
    if (!selectedId) {
      // No token selected — select this one
      selectToken(id);
      setDistanceInfo(null);
    } else if (id === selectedId) {
      // Clicked the already selected token — deselect
      selectToken(null);
      setDistanceInfo(null);
    } else {
      // Another token selected — show distance
      const target = useMap3dStore.getState().byId[id];
      const source = useMap3dStore.getState().byId[selectedId];
      if (target && source) {
        const dist = euclideanDist(source.pos, target.pos);
        const distFt = dist * 5; // 1 cell = 5ft
        setDistanceInfo(`${source.name} \u2192 ${target.name}: ${dist.toFixed(1)} cells (${distFt.toFixed(0)} ft)`);
      }
    }
  }, [selectedId, selectToken]);

  return (
    <div className="flex flex-col gap-1 p-3">
      <SectionLabel>All Tokens ({order.length})</SectionLabel>

      {distanceInfo && (
        <div
          className="rounded px-2 py-1 mb-1"
          style={{
            fontSize: 10,
            background: "rgba(96,165,250,0.15)",
            border: "1px solid rgba(96,165,250,0.25)",
            color: "#93c5fd",
          }}
        >
          {distanceInfo}
        </div>
      )}

      <div className="flex flex-col gap-0.5" style={{ maxHeight: 240, overflowY: "auto" }}>
        {order.map((id) => {
          const t = byId[id];
          if (!t) return null;
          const isSel = id === selectedId;
          return (
            <button
              key={id}
              onClick={() => handleTokenClick(id)}
              className="flex items-center gap-1.5 rounded px-1.5 py-1 text-left transition-colors w-full"
              style={{
                background: isSel ? "rgba(96,165,250,0.15)" : "rgba(255,255,255,0.02)",
                border: isSel ? "1px solid rgba(96,165,250,0.3)" : "1px solid transparent",
              }}
            >
              <div
                className="rounded-full shrink-0"
                style={{ width: 10, height: 10, background: t.color }}
              />
              <div className="flex flex-col min-w-0 flex-1">
                <span className="truncate" style={{ fontSize: 11, fontWeight: isSel ? 600 : 400 }}>
                  {t.name}
                </span>
                <span style={{ fontSize: 9, color: "rgba(255,255,255,0.3)", fontFamily: "monospace" }}>
                  ({t.pos.x}, {t.pos.y}, {t.pos.z})
                  {t.sizeFt && t.sizeFt !== 5 ? ` ${sizeFtToLabel(t.sizeFt)}` : ""}
                </span>
              </div>
              {isSel && (
                <span style={{ fontSize: 9, color: "#60a5fa" }}>✓</span>
              )}
            </button>
          );
        })}
      </div>

      {order.length === 0 && (
        <div style={{ fontSize: 11, color: "rgba(255,255,255,0.3)" }}>No tokens on map</div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// DM / Player View Toggle
// ---------------------------------------------------------------------------

function ViewModeToggle() {
  const viewMode = useMap3dStore((s) => s.viewMode);
  const setViewMode = useMap3dStore((s) => s.setViewMode);

  return (
    <div className="flex flex-col gap-1 p-3">
      <SectionLabel>View Mode</SectionLabel>
      <div className="flex gap-1">
        <button
          onClick={() => setViewMode("dm")}
          className="flex-1 rounded py-1 text-center transition-colors"
          style={{
            fontSize: 11,
            background: viewMode === "dm" ? "rgba(251,191,36,0.2)" : "rgba(255,255,255,0.05)",
            color: viewMode === "dm" ? "#fbbf24" : "rgba(255,255,255,0.5)",
            border: viewMode === "dm" ? "1px solid rgba(251,191,36,0.3)" : "1px solid rgba(255,255,255,0.1)",
          }}
        >
          DM
        </button>
        <button
          onClick={() => setViewMode("player")}
          className="flex-1 rounded py-1 text-center transition-colors"
          style={{
            fontSize: 11,
            background: viewMode === "player" ? "rgba(96,165,250,0.2)" : "rgba(255,255,255,0.05)",
            color: viewMode === "player" ? "#60a5fa" : "rgba(255,255,255,0.5)",
            border: viewMode === "player" ? "1px solid rgba(96,165,250,0.3)" : "1px solid rgba(255,255,255,0.1)",
          }}
        >
          Player
        </button>
      </div>
      <div style={{ fontSize: 9, color: "rgba(255,255,255,0.3)", marginTop: 2 }}>
        {viewMode === "dm"
          ? "Fog of War semi-transparent, walls 80% opaque"
          : "Fog of War fully hidden, walls 100% opaque"}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Per-token jump level control — sets token.jump via UPDATE_TOKEN
// ---------------------------------------------------------------------------

function TokenJumpControl({ token, mcpClient }: { token: MapToken; mcpClient: McpClient | null }) {
  const jumpLevel = token.jump ?? 0;

  const setJump = useCallback((newJump: number) => {
    const clamped = Math.max(0, newJump);
    if (mcpClient) {
      mcpClient.sendIntent("UPDATE_TOKEN", { id: token.id, jump: clamped });
    } else {
      useMap3dStore.getState().applyPatch([
        { op: "replace", path: `/tokens/${token.id}/jump`, value: clamped },
      ]);
    }
  }, [token.id, mcpClient]);

  return (
    <div>
      <SectionLabel>Jump Level</SectionLabel>
      <div className="flex items-center gap-2">
        <button
          onClick={() => setJump(jumpLevel - 1)}
          disabled={jumpLevel <= 0}
          className="rounded transition-colors"
          style={{
            width: 22, height: 22,
            background: "rgba(255,255,255,0.05)",
            border: "1px solid rgba(255,255,255,0.1)",
            color: jumpLevel <= 0 ? "rgba(255,255,255,0.15)" : "rgba(255,255,255,0.6)",
            fontSize: 14, lineHeight: 1,
          }}
        >
          -
        </button>
        <span style={{ width: 24, textAlign: "center", fontFamily: "monospace", fontSize: 12 }}>
          {jumpLevel}
        </span>
        <button
          onClick={() => setJump(jumpLevel + 1)}
          className="rounded transition-colors"
          style={{
            width: 22, height: 22,
            background: "rgba(255,255,255,0.05)",
            border: "1px solid rgba(255,255,255,0.1)",
            color: "rgba(255,255,255,0.6)",
            fontSize: 14, lineHeight: 1,
          }}
        >
          +
        </button>
      </div>
      <div style={{ fontSize: 10, color: "rgba(255,255,255,0.3)", marginTop: 4 }}>
        {jumpLevel === 0 ? "Cannot jump over terrain stacks" : `Can jump over ${jumpLevel} terrain stack layer${jumpLevel > 1 ? "s" : ""}`}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Spawn config sub-panel
// ---------------------------------------------------------------------------

function SpawnPanel() {
  const spawnName = useMap3dStore((s) => s.spawnName);
  const spawnColor = useMap3dStore((s) => s.spawnColor);
  const spawnShape = useMap3dStore((s) => s.spawnShape);
  const setSpawnName = useMap3dStore((s) => s.setSpawnName);
  const setSpawnColor = useMap3dStore((s) => s.setSpawnColor);
  const setSpawnShape = useMap3dStore((s) => s.setSpawnShape);

  return (
    <div className="flex flex-col gap-3 p-3">
      <SectionLabel>Spawn Token</SectionLabel>

      <div>
        <SectionLabel>Name</SectionLabel>
        <input
          value={spawnName}
          onChange={(e) => setSpawnName(e.target.value)}
          className="rounded px-2 py-1 w-full"
          style={{
            fontSize: 11, background: "rgba(255,255,255,0.06)",
            border: "1px solid rgba(255,255,255,0.1)", color: "rgba(255,255,255,0.85)",
            outline: "none",
          }}
          placeholder="Token name"
        />
      </div>

      <div>
        <SectionLabel>Color</SectionLabel>
        <div className="flex items-center gap-2">
          <label
            className="rounded shrink-0 cursor-pointer"
            style={{
              width: 28, height: 28, background: spawnColor,
              border: "2px solid rgba(255,255,255,0.2)", position: "relative",
            }}
          >
            <input
              type="color"
              value={spawnColor}
              onChange={(e) => setSpawnColor(e.target.value)}
              style={{ opacity: 0, position: "absolute", width: "100%", height: "100%", cursor: "pointer" }}
            />
          </label>
          <span style={{ fontSize: 10, fontFamily: "monospace", color: "rgba(255,255,255,0.4)" }}>
            {spawnColor}
          </span>
        </div>
      </div>

      <div>
        <SectionLabel>Shape</SectionLabel>
        <TokenShapeDropdown
          value={spawnShape}
          onChange={(s) => setSpawnShape(s)}
        />
      </div>

      <Separator />
      <div style={{ fontSize: 11, color: "rgba(255,255,255,0.3)" }}>
        Click on the map to place a token with these settings.
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Brush size control — shared between terrain, fog, and block panels
// ---------------------------------------------------------------------------

function BrushSizeControl() {
  const brushSize = useMap3dStore((s) => s.brushSize);
  const setBrushSize = useMap3dStore((s) => s.setBrushSize);

  return (
    <div className="flex flex-col gap-1">
      <SectionLabel>Brush Size: {brushSize}x{brushSize}</SectionLabel>
      <div className="flex items-center gap-2">
        <input
          type="range"
          min={1}
          max={10}
          value={brushSize}
          onChange={(e) => setBrushSize(Number(e.target.value))}
          style={{ flex: 1, accentColor: "#60a5fa" }}
        />
        <span style={{ fontSize: 11, fontFamily: "monospace", color: "rgba(255,255,255,0.5)", minWidth: 20, textAlign: "right" }}>
          {brushSize}
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Terrain Structure Presets (Stamps)
// ---------------------------------------------------------------------------

function TerrainStampPanel() {
  const selectedPresetId = useMap3dStore((s) => s.selectedPresetId);
  const setSelectedPreset = useMap3dStore((s) => s.setSelectedPreset);
  const stampRotation = useMap3dStore((s) => s.stampRotation);
  const setStampRotation = useMap3dStore((s) => s.setStampRotation);
  const [expandedCat, setExpandedCat] = useState<PresetCategory | null>(null);

  const selectedPreset = selectedPresetId
    ? TERRAIN_PRESETS.find((p) => p.id === selectedPresetId) ?? null
    : null;

  return (
    <div className="flex flex-col gap-2">
      <SectionLabel>Structure Presets</SectionLabel>

      {/* Category buttons */}
      <div className="flex flex-wrap gap-1">
        {PRESET_CATEGORIES.map((cat) => {
          const isExpanded = expandedCat === cat;
          return (
            <button
              key={cat}
              onClick={() => setExpandedCat(isExpanded ? null : cat)}
              className="rounded px-1.5 py-0.5 transition-colors"
              style={{
                fontSize: 10,
                background: isExpanded ? "rgba(96,165,250,0.2)" : "rgba(255,255,255,0.05)",
                color: isExpanded ? "#60a5fa" : "rgba(255,255,255,0.5)",
                border: isExpanded ? "1px solid rgba(96,165,250,0.3)" : "1px solid rgba(255,255,255,0.1)",
              }}
            >
              {PRESET_CATEGORY_LABELS[cat]}
            </button>
          );
        })}
      </div>

      {/* Preset list for expanded category */}
      {expandedCat && (
        <div className="flex flex-col gap-0.5" style={{ maxHeight: 120, overflowY: "auto" }}>
          {TERRAIN_PRESETS.filter((p) => p.category === expandedCat).map((preset) => {
            const isActive = selectedPresetId === preset.id;
            const dims = getRotatedDimensions(preset, stampRotation);
            return (
              <button
                key={preset.id}
                onClick={() => setSelectedPreset(isActive ? null : preset.id)}
                className="flex items-center gap-1.5 rounded px-1.5 py-1 text-left transition-colors w-full"
                style={{
                  background: isActive ? "rgba(96,165,250,0.15)" : "rgba(255,255,255,0.02)",
                  border: isActive ? "1px solid rgba(96,165,250,0.3)" : "1px solid transparent",
                }}
                title={preset.description}
              >
                <span style={{ fontSize: 10 }} className="truncate flex-1">{preset.name}</span>
                <span style={{ fontSize: 9, color: "rgba(255,255,255,0.3)", fontFamily: "monospace" }}>
                  {dims.w}x{dims.h}
                  {Object.keys(preset.layers).length > 1 ? `x${Object.keys(preset.layers).length}` : ""}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Rotation control (only when a preset is selected) */}
      {selectedPreset && (
        <div className="flex items-center gap-2">
          <span style={{ fontSize: 10, color: "rgba(255,255,255,0.4)" }}>Rotate:</span>
          {[0, 1, 2, 3].map((r) => (
            <button
              key={r}
              onClick={() => setStampRotation(r)}
              className="rounded transition-colors"
              style={{
                width: 22, height: 22,
                fontSize: 10,
                background: stampRotation === r ? "rgba(96,165,250,0.2)" : "rgba(255,255,255,0.05)",
                color: stampRotation === r ? "#60a5fa" : "rgba(255,255,255,0.4)",
                border: stampRotation === r ? "1px solid rgba(96,165,250,0.3)" : "1px solid rgba(255,255,255,0.1)",
              }}
            >
              {r * 90}
            </button>
          ))}
        </div>
      )}

      {selectedPreset && (
        <div style={{ fontSize: 10, color: "rgba(255,255,255,0.3)" }}>
          Click on map to place "{selectedPreset.name}"
        </div>
      )}

      {!selectedPresetId && (
        <div style={{ fontSize: 10, color: "rgba(255,255,255,0.25)" }}>
          Select a preset to stamp terrain structures
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Terrain opacity slider — per-terrain-type opacity with DM/Player caps
// ---------------------------------------------------------------------------

function TerrainOpacityControl() {
  const selected = useMap3dStore((s) => s.selectedTerrainType);
  const terrainOpacity = useMap3dStore((s) => s.terrainOpacity);
  const setTerrainOpacity = useMap3dStore((s) => s.setTerrainOpacity);
  const viewMode = useMap3dStore((s) => s.viewMode);

  const currentOpacity = terrainOpacity[selected] ?? 1.0;
  const cap = viewMode === "dm" ? 0.8 : 1.0;
  const displayVal = Math.round(currentOpacity * 100);

  return (
    <div className="flex flex-col gap-1">
      <SectionLabel>Opacity: {displayVal}% (max {Math.round(cap * 100)}%)</SectionLabel>
      <div className="flex items-center gap-2">
        <input
          type="range"
          min={0}
          max={100}
          value={displayVal}
          onChange={(e) => setTerrainOpacity(selected, Number(e.target.value) / 100)}
          style={{ flex: 1, accentColor: "#60a5fa" }}
        />
        <span style={{ fontSize: 11, fontFamily: "monospace", color: "rgba(255,255,255,0.5)", minWidth: 28, textAlign: "right" }}>
          {displayVal}%
        </span>
      </div>
      <div style={{ fontSize: 9, color: "rgba(255,255,255,0.25)" }}>
        {viewMode === "dm" ? "DM cap: 80%" : "Player cap: 100%"}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Terrain palette sub-panel — presets + custom color wheel + recently used
// ---------------------------------------------------------------------------

function TerrainPanel() {
  const selected = useMap3dStore((s) => s.selectedTerrainType);
  const setSelected = useMap3dStore((s) => s.setSelectedTerrainType);
  const recentColors = useMap3dStore((s) => s.recentTerrainColors);
  const addRecentColor = useMap3dStore((s) => s.addRecentTerrainColor);
  const customTerrainColors = useMap3dStore((s) => s.customTerrainColors);
  const [customColor, setCustomColor] = useState("#7c3aed");

  // Build reverse map: hex -> index for custom colors
  const hexToIndex = new Map<string, number>();
  for (const [k, v] of Object.entries(customTerrainColors)) {
    hexToIndex.set(v.toLowerCase(), Number(k));
  }

  const applyCustomColor = useCallback(() => {
    // For custom colors, we use selectedTerrainType of 16+ from the server
    // Client stores custom color in recentColors and paints with it
    addRecentColor(customColor);
  }, [customColor, addRecentColor]);

  return (
    <div className="flex flex-col gap-3 p-3">
      <SectionLabel>Terrain Presets</SectionLabel>
      <div className="grid gap-1" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
        {TERRAIN_COLORS.map((color, i) => {
          const isActive = selected === i;
          return (
            <button
              key={i}
              onClick={() => setSelected(i)}
              className="rounded transition-all"
              style={{
                width: "100%",
                aspectRatio: "1",
                background: i === 0 ? "repeating-conic-gradient(rgba(255,255,255,0.05) 0% 25%, transparent 0% 50%) 0 0 / 8px 8px" : color,
                border: isActive ? "2px solid #60a5fa" : "1px solid rgba(255,255,255,0.1)",
                outline: isActive ? "1px solid rgba(96,165,250,0.4)" : "none",
              }}
              title={TERRAIN_LABELS[i] ?? `Type ${i}`}
            />
          );
        })}
      </div>
      <div style={{ fontSize: 11, color: "rgba(255,255,255,0.5)" }}>
        {TERRAIN_LABELS[selected] ?? `Type ${selected}`}
      </div>

      <Separator />

      <SectionLabel>Custom Color</SectionLabel>
      <div className="flex items-center gap-2">
        <label
          className="rounded shrink-0 cursor-pointer"
          style={{
            width: 28, height: 28, background: customColor,
            border: "2px solid rgba(255,255,255,0.2)", position: "relative",
          }}
        >
          <input
            type="color"
            value={customColor}
            onChange={(e) => setCustomColor(e.target.value)}
            style={{ opacity: 0, position: "absolute", width: "100%", height: "100%", cursor: "pointer" }}
          />
        </label>
        <button
          onClick={applyCustomColor}
          className="rounded px-2 py-0.5 transition-colors"
          style={{
            fontSize: 10,
            background: "rgba(96,165,250,0.15)",
            color: "#93c5fd",
            border: "1px solid rgba(96,165,250,0.2)",
          }}
        >
          Use Color
        </button>
        <span style={{ fontSize: 9, fontFamily: "monospace", color: "rgba(255,255,255,0.3)" }}>
          {customColor}
        </span>
      </div>

      {recentColors.length > 0 && (
        <>
          <SectionLabel>Recently Used ({recentColors.length})</SectionLabel>
          <div className="flex flex-wrap gap-1">
            {recentColors.map((hex, i) => (
              <button
                key={`${hex}-${i}`}
                onClick={() => { setCustomColor(hex); addRecentColor(hex); }}
                className="rounded transition-all"
                style={{
                  width: 18, height: 18,
                  background: hex,
                  border: "1px solid rgba(255,255,255,0.15)",
                }}
                title={hex}
              />
            ))}
          </div>
        </>
      )}

      <Separator />
      <TerrainOpacityControl />
      <Separator />
      <TerrainStampPanel />
      <Separator />
      <BrushSizeControl />
      <Separator />
      <div style={{ fontSize: 11, color: "rgba(255,255,255,0.3)" }}>
        Click/drag on map to paint terrain.
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Fog sub-panel
// ---------------------------------------------------------------------------

function FogPanel() {
  const fogReveal = useMap3dStore((s) => s.fogReveal);
  const setFogReveal = useMap3dStore((s) => s.setFogReveal);

  return (
    <div className="flex flex-col gap-3 p-3">
      <SectionLabel>Fog Mode</SectionLabel>
      <div className="flex gap-1">
        <button
          onClick={() => setFogReveal(true)}
          className="flex-1 rounded py-1 text-center transition-colors"
          style={{
            fontSize: 12,
            background: fogReveal ? "rgba(96,165,250,0.2)" : "rgba(255,255,255,0.05)",
            color: fogReveal ? "#60a5fa" : "rgba(255,255,255,0.5)",
            border: fogReveal ? "1px solid rgba(96,165,250,0.3)" : "1px solid rgba(255,255,255,0.1)",
          }}
        >
          Reveal
        </button>
        <button
          onClick={() => setFogReveal(false)}
          className="flex-1 rounded py-1 text-center transition-colors"
          style={{
            fontSize: 12,
            background: !fogReveal ? "rgba(96,165,250,0.2)" : "rgba(255,255,255,0.05)",
            color: !fogReveal ? "#60a5fa" : "rgba(255,255,255,0.5)",
            border: !fogReveal ? "1px solid rgba(96,165,250,0.3)" : "1px solid rgba(255,255,255,0.1)",
          }}
        >
          Hide
        </button>
      </div>
      <Separator />
      <BrushSizeControl />
      <Separator />
      <div style={{ fontSize: 11, color: "rgba(255,255,255,0.3)" }}>
        Click/drag on map to {fogReveal ? "reveal" : "hide"} fog.
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Obstacle sub-panel (add mode)
// ---------------------------------------------------------------------------

function ObstacleAddPanel() {
  const obstacles = useMap3dStore((s) => s.obstacles);
  const count = Object.keys(obstacles).length;

  return (
    <div className="flex flex-col gap-3 p-3">
      <SectionLabel>Add Obstacle</SectionLabel>
      <div style={{ fontSize: 12 }}>
        {count} obstacle{count !== 1 ? "s" : ""} on map
      </div>
      <Separator />
      <div style={{ fontSize: 11, color: "rgba(255,255,255,0.3)" }}>
        Click-drag on map to draw a sized obstacle. Single click places a 0.5x0.5 wall.
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// FX Inspector — shows active effects with delete buttons
// ---------------------------------------------------------------------------

function FxInspectorPanel({ mcpClient }: { mcpClient: McpClient | null }) {
  const effects = useMap3dStore((s) => s.effects);
  const activeTool = useMap3dStore((s) => s.activeTool);
  const showToast = useMap3dStore((s) => s.showToast);
  const effectList = Object.values(effects);

  const toolLabel: Record<string, string> = {
    fx_sphere: "Sphere",
    fx_cone: "Cone",
    fx_ring: "Ring",
    fx_impact: "Impact",
    fx_teleport: "Teleport",
    fx_clear: "Clear All",
  };

  const deleteEffect = useCallback((id: string) => {
    if (!mcpClient) return;
    mcpClient.sendIntent("DELETE_EFFECT", { id });
  }, [mcpClient]);

  const clearAll = useCallback(() => {
    if (!mcpClient) return;
    const ids = Object.keys(effects);
    for (const id of ids) {
      mcpClient.sendIntent("DELETE_EFFECT", { id });
    }
    showToast("info", `Clearing ${ids.length} effects`);
  }, [mcpClient, effects, showToast]);

  return (
    <div className="flex flex-col gap-3 p-3">
      <SectionLabel>FX: {toolLabel[activeTool] ?? "Effects"}</SectionLabel>
      <div style={{ fontSize: 11, color: "rgba(255,255,255,0.3)" }}>
        {activeTool === "fx_clear"
          ? "Click anywhere on the map to clear all effects."
          : "Click on the map to place the effect at that position."}
      </div>

      {effectList.length > 0 && (
        <>
          <Separator />
          <SectionLabel>Active Effects ({effectList.length})</SectionLabel>
          <div className="flex flex-col gap-0.5" style={{ maxHeight: 200, overflowY: "auto" }}>
            {effectList.map((fx) => (
              <div
                key={fx.id}
                className="flex items-center justify-between rounded px-1.5 py-1"
                style={{
                  background: "rgba(255,255,255,0.03)",
                  border: "1px solid rgba(255,255,255,0.06)",
                }}
              >
                <div className="flex flex-col min-w-0">
                  <span style={{ fontSize: 10, color: "rgba(255,255,255,0.6)" }} className="truncate">
                    {fx.kind} ({fx.shape.type})
                  </span>
                  <span style={{ fontSize: 9, color: "rgba(255,255,255,0.3)", fontFamily: "monospace" }}>
                    {fx.id.slice(0, 8)}
                  </span>
                </div>
                <button
                  onClick={() => deleteEffect(fx.id)}
                  className="rounded transition-colors shrink-0"
                  style={{
                    width: 18, height: 18,
                    background: "rgba(248,113,113,0.1)",
                    border: "1px solid rgba(248,113,113,0.2)",
                    color: "#f87171",
                    fontSize: 10, lineHeight: 1,
                  }}
                  title="Delete effect"
                >
                  x
                </button>
              </div>
            ))}
          </div>
          <button
            onClick={clearAll}
            className="rounded px-2 py-1 transition-colors w-full"
            style={{
              fontSize: 11,
              background: "rgba(248,113,113,0.1)",
              color: "#f87171",
              border: "1px solid rgba(248,113,113,0.2)",
            }}
          >
            Clear All Effects
          </button>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Block selection sub-panel — shown when a block cell is selected
// ---------------------------------------------------------------------------

function BlockPanel({ mcpClient }: { mcpClient: McpClient | null }) {
  const selectedBlockKey = useMap3dStore((s) => s.selectedBlockKey);
  const selectBlock = useMap3dStore((s) => s.selectBlock);
  const showToast = useMap3dStore((s) => s.showToast);

  const deleteBlock = useCallback(() => {
    if (!selectedBlockKey) return;
    const [x, y, z] = selectedBlockKey.split(",").map(Number);
    if (mcpClient) {
      const { promise } = mcpClient.sendIntent("CLEAR_BLOCK", { x, y, z });
      promise.then((ack) => {
        if (ack.accepted) {
          selectBlock(null);
          showToast("info", `Block at (${x},${y},${z}) removed`);
        } else {
          showToast("error", `Remove rejected: ${ack.reason ?? "unknown"}`);
        }
      }).catch((err: Error) => showToast("error", err.message));
    } else {
      useMap3dStore.getState().applyPatch([
        { op: "remove", path: `/blocked/${selectedBlockKey}` },
      ]);
      selectBlock(null);
    }
  }, [selectedBlockKey, mcpClient, selectBlock, showToast]);

  if (!selectedBlockKey) return null;

  const [bx, by, bz] = selectedBlockKey.split(",").map(Number);

  return (
    <div className="flex flex-col gap-3 p-3">
      <SectionLabel>Selected Block</SectionLabel>
      <div className="flex gap-2" style={{ fontSize: 12, fontFamily: "monospace" }}>
        <div className="flex flex-col items-center">
          <span style={{ color: "rgba(255,255,255,0.35)", fontSize: 10 }}>X</span>
          <span>{bx}</span>
        </div>
        <div className="flex flex-col items-center">
          <span style={{ color: "rgba(255,255,255,0.35)", fontSize: 10 }}>Y</span>
          <span>{by}</span>
        </div>
        <div className="flex flex-col items-center">
          <span style={{ color: "rgba(255,255,255,0.35)", fontSize: 10 }}>Z</span>
          <span>{bz}</span>
        </div>
      </div>

      <Separator />

      <button
        onClick={deleteBlock}
        className="w-full rounded py-1.5 transition-colors"
        style={{
          fontSize: 12,
          background: "rgba(248,113,113,0.15)",
          color: "#f87171",
          border: "1px solid rgba(248,113,113,0.3)",
        }}
      >
        Remove Block
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Obstacle edit sub-panel (select/delete/resize)
// ---------------------------------------------------------------------------

function ObstacleEditPanel({ mcpClient }: { mcpClient: McpClient | null }) {
  const obstacles = useMap3dStore((s) => s.obstacles);
  const selectedObstacleId = useMap3dStore((s) => s.selectedObstacleId);
  const selectObstacle = useMap3dStore((s) => s.selectObstacle);
  const showToast = useMap3dStore((s) => s.showToast);

  const obs = selectedObstacleId ? obstacles[selectedObstacleId] ?? null : null;

  const deleteObstacle = useCallback(() => {
    if (!obs || !mcpClient) return;
    const { opId, promise } = mcpClient.sendIntent("DELETE_OBSTACLE", { id: obs.id });
    if (!opId) {
      promise.catch((err: Error) => showToast("error", err.message));
      return;
    }
    promise.then((ack) => {
      if (ack.accepted) {
        selectObstacle(null);
      } else {
        showToast("error", `Delete rejected: ${ack.reason ?? "unknown"}`);
      }
    }).catch((err: Error) => showToast("error", err.message));
  }, [obs, mcpClient, selectObstacle, showToast]);

  const updateSize = useCallback((axis: "w" | "h" | "d", delta: number) => {
    if (!obs || !mcpClient) return;
    const newSize = { ...obs.size, [axis]: Math.max(1, obs.size[axis] + delta) };
    const { opId, promise } = mcpClient.sendIntent("UPDATE_OBSTACLE", {
      id: obs.id,
      size: newSize,
    });
    if (!opId) {
      promise.catch((err: Error) => showToast("error", err.message));
      return;
    }
    promise.then((ack) => {
      if (!ack.accepted) {
        showToast("error", `Resize rejected: ${ack.reason ?? "unknown"}`);
      }
    }).catch((err: Error) => showToast("error", err.message));
  }, [obs, mcpClient, showToast]);

  if (!obs) {
    return (
      <div className="flex flex-col gap-3 p-3">
        <SectionLabel>Edit Obstacle</SectionLabel>
        <div style={{ fontSize: 12, color: "rgba(255,255,255,0.3)" }}>
          Click an obstacle on the map to select it.
        </div>
        <div style={{ fontSize: 11, color: "rgba(255,255,255,0.3)" }}>
          {Object.keys(obstacles).length} obstacle{Object.keys(obstacles).length !== 1 ? "s" : ""} on map
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 p-3">
      <SectionLabel>Selected Obstacle</SectionLabel>

      <div style={{ fontSize: 12 }}>
        <span style={{ color: "rgba(255,255,255,0.5)" }}>Kind:</span> {obs.kind}
      </div>
      <div style={{ fontSize: 12 }}>
        <span style={{ color: "rgba(255,255,255,0.5)" }}>ID:</span>{" "}
        <span style={{ fontFamily: "monospace", fontSize: 10 }}>{obs.id.slice(0, 12)}</span>
      </div>

      <Separator />

      <div>
        <SectionLabel>Position</SectionLabel>
        <div className="flex gap-2" style={{ fontSize: 12, fontFamily: "monospace" }}>
          {(["x", "y", "z"] as const).map((axis) => (
            <div key={axis} className="flex flex-col items-center">
              <span style={{ color: "rgba(255,255,255,0.35)", fontSize: 10 }}>{axis.toUpperCase()}</span>
              <span>{obs.pos[axis]}</span>
            </div>
          ))}
        </div>
      </div>

      <Separator />

      <div>
        <SectionLabel>Size</SectionLabel>
        {(["w", "h", "d"] as const).map((axis) => (
          <div key={axis} className="flex items-center justify-between mb-1">
            <span style={{ fontSize: 11, color: "rgba(255,255,255,0.5)", width: 14 }}>
              {axis.toUpperCase()}
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => updateSize(axis, -1)}
                disabled={obs.size[axis] <= 1}
                className="rounded transition-colors"
                style={{
                  width: 22, height: 22,
                  background: "rgba(255,255,255,0.05)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  color: obs.size[axis] <= 1 ? "rgba(255,255,255,0.15)" : "rgba(255,255,255,0.6)",
                  fontSize: 14, lineHeight: 1,
                }}
              >
                -
              </button>
              <span style={{ width: 24, textAlign: "center", fontFamily: "monospace", fontSize: 12 }}>
                {obs.size[axis]}
              </span>
              <button
                onClick={() => updateSize(axis, 1)}
                className="rounded transition-colors"
                style={{
                  width: 22, height: 22,
                  background: "rgba(255,255,255,0.05)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  color: "rgba(255,255,255,0.6)",
                  fontSize: 14, lineHeight: 1,
                }}
              >
                +
              </button>
            </div>
          </div>
        ))}
      </div>

      <Separator />

      <button
        onClick={deleteObstacle}
        className="w-full rounded py-1.5 transition-colors"
        style={{
          fontSize: 12,
          background: "rgba(248,113,113,0.15)",
          color: "#f87171",
          border: "1px solid rgba(248,113,113,0.3)",
        }}
      >
        Delete Obstacle
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Camera Settings Panel — sensitivity, speeds, invert Y
// ---------------------------------------------------------------------------

const CAMERA_SLIDER_FIELDS: {
  key: keyof CameraSettings;
  label: string;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
}[] = [
  { key: "sensitivity", label: "Mouse Sensitivity", min: 0.1, max: 3.0, step: 0.1, format: (v) => v.toFixed(1) },
  { key: "flythroughSpeed", label: "Fly Speed (cells/s)", min: 1, max: 30, step: 1, format: (v) => String(v) },
  { key: "flythroughBoost", label: "Fly Shift Boost", min: 1, max: 10, step: 0.5, format: (v) => `${v}x` },
  { key: "orbitZoomSpeed", label: "Orbit Zoom Speed", min: 0.5, max: 5.0, step: 0.1, format: (v) => v.toFixed(1) },
  { key: "orbitPanSpeed", label: "Orbit Pan Speed", min: 0.5, max: 5.0, step: 0.1, format: (v) => v.toFixed(1) },
];

function CameraSettingsPanel() {
  const cameraSettings = useMap3dStore((s) => s.cameraSettings);
  const setCameraSettings = useMap3dStore((s) => s.setCameraSettings);
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="flex flex-col gap-1 p-3" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex items-center gap-1 w-full text-left"
        style={{ fontSize: 10, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em", color: "rgba(255,255,255,0.4)" }}
      >
        <span style={{ transform: expanded ? "rotate(90deg)" : "rotate(0deg)", transition: "transform 0.15s", display: "inline-block" }}>
          &#9654;
        </span>
        Camera Settings
      </button>

      {expanded && (
        <div className="flex flex-col gap-2 mt-1">
          {/* Invert Y toggle */}
          <label className="flex items-center gap-2 cursor-pointer" style={{ fontSize: 10 }}>
            <input
              type="checkbox"
              checked={cameraSettings.invertY}
              onChange={(e) => setCameraSettings({ invertY: e.target.checked })}
              style={{ accentColor: "#60a5fa" }}
            />
            <span style={{ color: "rgba(255,255,255,0.5)" }}>Invert Y Axis</span>
          </label>

          {/* Sliders */}
          {CAMERA_SLIDER_FIELDS.map(({ key, label, min, max, step, format }) => (
            <div key={key} className="flex flex-col gap-0.5">
              <div className="flex items-center justify-between">
                <span style={{ fontSize: 10, color: "rgba(255,255,255,0.4)" }}>{label}</span>
                <span style={{ fontSize: 10, fontFamily: "monospace", color: "rgba(255,255,255,0.5)" }}>
                  {format(cameraSettings[key] as number)}
                </span>
              </div>
              <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={cameraSettings[key] as number}
                onChange={(e) => setCameraSettings({ [key]: parseFloat(e.target.value) })}
                className="w-full"
                style={{ accentColor: "#60a5fa", height: 4 }}
              />
            </div>
          ))}

          {/* Reset button */}
          <button
            onClick={() => setCameraSettings({ ...DEFAULT_CAMERA_SETTINGS })}
            className="rounded px-2 py-0.5 transition-colors"
            style={{
              fontSize: 10,
              background: "rgba(255,255,255,0.05)",
              color: "rgba(255,255,255,0.4)",
              border: "1px solid rgba(255,255,255,0.1)",
            }}
          >
            Reset to Defaults
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Save / Load map panel
// ---------------------------------------------------------------------------

function SaveLoadPanel({ mcpClient }: { mcpClient: McpClient | null }) {
  const showToast = useMap3dStore((s) => s.showToast);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSave = useCallback(() => {
    const state = useMap3dStore.getState();
    const { meta, byId, order, blocked, terrain, fog, obstacles, customTerrainColors, timeline } = state;

    // Encode terrain and fog to base64
    const terrainB64 = btoa(String.fromCharCode(...terrain));
    const fogB64 = btoa(String.fromCharCode(...fog));

    const snapshot = {
      meta,
      tokens: order.map((id) => byId[id]).filter(Boolean),
      blocked: [...blocked],
      obstacles: Object.values(obstacles),
      terrainB64,
      fogB64,
      customTerrainColors,
      timeline,
      savedAt: new Date().toISOString(),
    };

    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dnd-map-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("info", "Map saved to file");
  }, [showToast]);

  const handleLoad = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const snapshot = JSON.parse(reader.result as string);
        if (!snapshot.meta || !snapshot.tokens) {
          showToast("error", "Invalid map file: missing meta or tokens");
          return;
        }
        if (mcpClient) {
          const { promise } = mcpClient.sendIntent("LOAD_MAP", { snapshot });
          promise.then((ack) => {
            if (ack.accepted) {
              showToast("info", "Map loaded from file");
            } else {
              showToast("error", `Load rejected: ${ack.reason ?? "unknown"}`);
            }
          }).catch((err: Error) => showToast("error", err.message));
        } else {
          useMap3dStore.getState().applySnapshot(snapshot);
          showToast("info", "Map loaded (local mode)");
        }
      } catch (err) {
        showToast("error", `Failed to parse map file: ${(err as Error).message}`);
      }
    };
    reader.readAsText(file);
    // Reset so re-selecting the same file triggers onChange again
    e.target.value = "";
  }, [mcpClient, showToast]);

  const handleNewMap = useCallback(() => {
    const shouldSave = window.confirm("Save current map before starting a new session?");
    if (shouldSave) {
      handleSave();
    }
    if (mcpClient) {
      const { promise } = mcpClient.sendIntent("NEW_MAP", {});
      promise.then((ack) => {
        if (ack.accepted) {
          showToast("info", "New map session started");
        } else {
          showToast("error", `New map rejected: ${ack.reason ?? "unknown"}`);
        }
      }).catch((err: Error) => showToast("error", err.message));
    } else {
      showToast("info", "New map (local mode — refresh page)");
    }
  }, [mcpClient, showToast, handleSave]);

  return (
    <div className="flex flex-col gap-2 p-3" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
      <SectionLabel>Save / Load</SectionLabel>
      <div className="flex gap-1">
        <button
          onClick={handleSave}
          className="flex-1 rounded py-1 text-center transition-colors"
          style={{
            fontSize: 11,
            background: "rgba(96,165,250,0.15)",
            color: "#93c5fd",
            border: "1px solid rgba(96,165,250,0.2)",
          }}
        >
          Save Map
        </button>
        <button
          onClick={() => fileInputRef.current?.click()}
          className="flex-1 rounded py-1 text-center transition-colors"
          style={{
            fontSize: 11,
            background: "rgba(250,204,21,0.1)",
            color: "#fcd34d",
            border: "1px solid rgba(250,204,21,0.2)",
          }}
        >
          Load Map
        </button>
      </div>
      <button
        onClick={handleNewMap}
        className="rounded py-1 text-center transition-colors w-full"
        style={{
          fontSize: 11,
          background: "rgba(74,222,128,0.1)",
          color: "#4ade80",
          border: "1px solid rgba(74,222,128,0.2)",
        }}
      >
        New Map
      </button>
      <input
        ref={fileInputRef}
        type="file"
        accept=".json"
        onChange={handleLoad}
        style={{ display: "none" }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function MapInspector({ mcpClient }: MapInspectorProps) {
  const activeTool = useMap3dStore((s) => s.activeTool);
  const meta = useMap3dStore((s) => s.meta);
  const zSlice = useMap3dStore((s) => s.zSlice);

  // Context-sensitive panel title
  const isFxTool = activeTool.startsWith("fx_");
  const panelTitle =
    activeTool === "terrain" ? "Terrain" :
    activeTool === "fog" ? "Fog of War" :
    activeTool === "obstacle_add" ? "Obstacles" :
    activeTool === "obstacle_edit" ? "Obstacles" :
    activeTool === "spawn" ? "Spawn" :
    isFxTool ? "Effects" :
    "Inspector";

  return (
    <div
      className="flex flex-col shrink-0 overflow-y-auto"
      style={{
        width: 220,
        background: "rgba(15, 15, 25, 0.95)",
        borderLeft: "1px solid rgba(255,255,255,0.08)",
        fontFamily: "system-ui, -apple-system, sans-serif",
        fontSize: 13,
        color: "rgba(255,255,255,0.85)",
      }}
    >
      {/* Header */}
      <div
        className="px-3 py-2 shrink-0"
        style={{
          borderBottom: "1px solid rgba(255,255,255,0.08)",
          fontSize: 11,
          fontWeight: 600,
          textTransform: "uppercase",
          letterSpacing: "0.05em",
          color: "rgba(255,255,255,0.4)",
        }}
      >
        {panelTitle}
      </div>

      {/* DM / Player view toggle (always visible) */}
      <ViewModeToggle />
      <Separator />

      {/* Tool-specific content */}
      {activeTool === "spawn" && <SpawnPanel />}
      {activeTool === "terrain" && <TerrainPanel />}
      {activeTool === "fog" && <FogPanel />}
      {activeTool === "obstacle_add" && <ObstacleAddPanel />}
      {activeTool === "obstacle_edit" && <ObstacleEditPanel mcpClient={mcpClient} />}
      {isFxTool && <FxInspectorPanel mcpClient={mcpClient} />}
      {activeTool === "select" && <BlockPanel mcpClient={mcpClient} />}
      {activeTool === "select" && <ObstacleEditPanel mcpClient={mcpClient} />}
      {(activeTool === "select" || activeTool === "block" || activeTool === "spawn" || isFxTool) && <TokenPanel mcpClient={mcpClient} />}

      <Separator />

      {/* Token list (always visible) */}
      <TokenListPanel />

      {/* Map Menu (generate / startup / semi-custom) */}
      <MapMenu mcpClient={mcpClient} />

      {/* Camera Settings */}
      <CameraSettingsPanel />

      {/* Save / Load map */}
      <SaveLoadPanel mcpClient={mcpClient} />

      {/* Map info footer (always visible) */}
      <div className="mt-auto p-3" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
        <div style={{ fontSize: 10, color: "rgba(255,255,255,0.3)", fontFamily: "monospace" }}>
          {meta.w}x{meta.h}x{meta.d} &middot; Z={zSlice}
        </div>
      </div>
    </div>
  );
}
