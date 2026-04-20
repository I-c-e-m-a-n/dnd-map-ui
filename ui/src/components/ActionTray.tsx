/**
 * ActionTray — Quick-access buttons for common FX and QoL actions.
 *
 * Docked at the bottom-left of the viewport, above the command bar.
 * Each button sends a pre-configured CREATE_EFFECT intent or triggers
 * a local action (ping, measure).
 *
 * Buttons:
 *   Ping, Sphere, Cone, Ring, Impact, Teleport, Clear FX
 */

import { useCallback } from "react";
import { useMap3dStore } from "../store/map3dStore.js";
import type { McpClient } from "../lib/mcpClient.js";

export interface ActionTrayProps {
  mcpClient: McpClient | null;
}

interface TrayButton {
  id: string;
  label: string;
  icon: string;
  title: string;
}

const BUTTONS: TrayButton[] = [
  { id: "ping", label: "Ping", icon: "\u25C9", title: "Switch to Ping tool" },
  { id: "sphere", label: "Sphere", icon: "\u25CB", title: "Place sphere effect (use CommandBar for params)" },
  { id: "cone", label: "Cone", icon: "\u25E4", title: "Place cone effect" },
  { id: "ring", label: "Ring", icon: "\u25EF", title: "Place ring effect" },
  { id: "impact", label: "Impact", icon: "\u2738", title: "Place impact burst" },
  { id: "teleport", label: "Teleport", icon: "\u29BB", title: "Place teleport swirl" },
  { id: "clear", label: "Clear", icon: "\u2715", title: "Clear all effects" },
];

export function ActionTray({ mcpClient }: ActionTrayProps) {
  const setActiveTool = useMap3dStore((s) => s.setActiveTool);
  const hoverCell = useMap3dStore((s) => s.hoverCell);
  const zSlice = useMap3dStore((s) => s.zSlice);
  const effects = useMap3dStore((s) => s.effects);
  const showToast = useMap3dStore((s) => s.showToast);

  const handleClick = useCallback(
    (id: string) => {
      if (id === "ping") {
        setActiveTool("ping");
        return;
      }

      if (id === "clear") {
        if (!mcpClient) return;
        const ids = Object.keys(effects);
        if (ids.length === 0) {
          showToast("info", "No active effects");
          return;
        }
        for (const eid of ids) {
          mcpClient.sendIntent("DELETE_EFFECT", { id: eid });
        }
        showToast("info", `Clearing ${ids.length} effects`);
        return;
      }

      // For FX buttons, create an effect at the hovered cell or center of map
      if (!mcpClient) {
        showToast("error", "Not connected");
        return;
      }

      const pos = hoverCell ?? { x: 5, y: 5, z: zSlice };

      const presets: Record<string, Record<string, unknown>> = {
        sphere: {
          kind: "spell_sphere",
          anchor: { type: "world", pos },
          shape: { type: "sphere", radiusCells: 3 },
          style: { palette: "fire", intensity: 0.8, opacity: 0.6 },
          ttlMs: 5000,
        },
        cone: {
          kind: "spell_cone",
          anchor: { type: "world", pos },
          shape: { type: "cone", lengthCells: 4, angleDeg: 60, direction: { dx: 1, dy: 0 } },
          style: { palette: "ice", intensity: 0.8, opacity: 0.6 },
          ttlMs: 5000,
        },
        ring: {
          kind: "spell_ring",
          anchor: { type: "world", pos },
          shape: { type: "ring", radiusCells: 3 },
          style: { palette: "arcane", intensity: 0.8, opacity: 0.6 },
          ttlMs: 5000,
        },
        impact: {
          kind: "impact_burst",
          anchor: { type: "world", pos },
          shape: { type: "point", radiusCells: 2 },
          style: { palette: "lightning", intensity: 1.0, opacity: 0.7 },
          ttlMs: 1500,
        },
        teleport: {
          kind: "teleport",
          anchor: { type: "world", pos },
          shape: { type: "point" },
          style: { palette: "arcane", intensity: 0.9, opacity: 0.7 },
          ttlMs: 2000,
        },
      };

      const payload = presets[id];
      if (payload) {
        mcpClient.sendIntent("CREATE_EFFECT", payload);
      }
    },
    [mcpClient, hoverCell, zSlice, effects, setActiveTool, showToast]
  );

  return (
    <div
      className="absolute bottom-14 left-1/2 -translate-x-1/2 z-20 pointer-events-auto flex gap-1"
      style={{
        background: "rgba(10, 10, 20, 0.85)",
        backdropFilter: "blur(8px)",
        borderRadius: 8,
        padding: "4px 6px",
        border: "1px solid rgba(255,255,255,0.08)",
      }}
    >
      {BUTTONS.map((btn) => (
        <button
          key={btn.id}
          onClick={() => handleClick(btn.id)}
          title={btn.title}
          className="flex flex-col items-center justify-center px-2 py-1 rounded hover:bg-white/10 transition-colors"
          style={{
            minWidth: 42,
            fontSize: 11,
            color: btn.id === "clear" ? "rgba(248,113,113,0.8)" : "rgba(255,255,255,0.7)",
            fontFamily: "system-ui, sans-serif",
            cursor: "pointer",
            border: "none",
            background: "transparent",
          }}
        >
          <span style={{ fontSize: 16, lineHeight: 1.2 }}>{btn.icon}</span>
          <span>{btn.label}</span>
        </button>
      ))}
    </div>
  );
}
