/**
 * MapToolbar — Left-side vertical tool rail for the map MVP UI.
 *
 * Tool groups:
 *   Core:    Select/Move (V), Block Cell (B)
 *   Paint:   Terrain (T), Fog (F)
 *   Build:   Obstacle Add (O), Obstacle Edit (E)
 *   Comms:   Ping (P)
 *
 * Keyboard shortcuts: press the shortcut key to activate the tool.
 */

import { useEffect } from "react";
import { useMap3dStore, type ActiveTool } from "../store/map3dStore.js";

// ---------------------------------------------------------------------------
// Tool definitions
// ---------------------------------------------------------------------------

interface ToolDef {
  id: ActiveTool;
  label: string;
  shortcut: string;
  icon: string;
  group: "core" | "paint" | "build" | "comms" | "fx";
}

const TOOLS: ToolDef[] = [
  { id: "select",        label: "Select / Move",   shortcut: "V", icon: "\u22B9", group: "core" },
  { id: "spawn",         label: "Spawn Token",     shortcut: "G", icon: "\u2726", group: "core" },
  { id: "block",         label: "Block Cell",      shortcut: "X", icon: "\u25A6", group: "core" },
  { id: "terrain",       label: "Terrain Paint",   shortcut: "T", icon: "\u25A8", group: "paint" },
  { id: "fog",           label: "Fog Paint",       shortcut: "R", icon: "\u2601", group: "paint" },
  { id: "obstacle_add",  label: "Add Obstacle",    shortcut: "C", icon: "\u25A3", group: "build" },
  { id: "obstacle_edit", label: "Edit Obstacle",   shortcut: "Q", icon: "\u270E", group: "build" },
  { id: "ping",          label: "Ping",            shortcut: "P", icon: "\u25C9", group: "comms" },
  { id: "fx_sphere",     label: "FX Sphere",       shortcut: "1", icon: "\u25CB", group: "fx" },
  { id: "fx_cone",       label: "FX Cone",         shortcut: "2", icon: "\u25E4", group: "fx" },
  { id: "fx_ring",       label: "FX Ring",         shortcut: "3", icon: "\u25EF", group: "fx" },
  { id: "fx_impact",     label: "FX Impact",       shortcut: "4", icon: "\u2738", group: "fx" },
  { id: "fx_teleport",   label: "FX Teleport",     shortcut: "5", icon: "\u29BB", group: "fx" },
  { id: "fx_clear",      label: "Clear FX",        shortcut: "0", icon: "\u2715", group: "fx" },
];

const GROUP_ORDER = ["core", "paint", "build", "comms", "fx"] as const;

/** Reverse map: lowercase shortcut key → tool id */
const SHORTCUT_MAP = new Map<string, ActiveTool>(
  TOOLS.map((t) => [t.shortcut.toLowerCase(), t.id])
);

/** Keys reserved exclusively for token movement — never used as tool shortcuts. */
const MOVEMENT_RESERVED = new Set(["w", "a", "s", "d", " ", "arrowup", "arrowdown", "arrowleft", "arrowright"]);

const FOCUS_BLOCK_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function MapToolbar() {
  const activeTool = useMap3dStore((s) => s.activeTool);
  const setActiveTool = useMap3dStore((s) => s.setActiveTool);

  // Global keyboard shortcuts for tool switching
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Skip if user is typing in a form field
      const el = document.activeElement;
      if (el && FOCUS_BLOCK_TAGS.has(el.tagName)) return;
      if ((el as HTMLElement)?.contentEditable === "true") return;

      const lk = e.key.toLowerCase();
      if (MOVEMENT_RESERVED.has(lk)) return; // never intercept movement keys
      const toolId = SHORTCUT_MAP.get(lk);
      if (toolId && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setActiveTool(toolId);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [setActiveTool]);

  // Group tools for visual separation
  const grouped = GROUP_ORDER.map((g) => TOOLS.filter((t) => t.group === g));

  return (
    <div
      className="flex flex-col gap-1 p-1 shrink-0"
      style={{
        width: 40,
        background: "rgba(15, 15, 25, 0.95)",
        borderRight: "1px solid rgba(255,255,255,0.08)",
      }}
    >
      {grouped.map((group, gi) => (
        <div key={gi} className="flex flex-col gap-1">
          {gi > 0 && (
            <div
              style={{
                height: 1,
                margin: "4px 6px",
                background: "rgba(255,255,255,0.06)",
              }}
            />
          )}
          {group.map((tool) => {
            const isActive = activeTool === tool.id;
            return (
              <button
                key={tool.id}
                onClick={() => setActiveTool(tool.id)}
                className="flex items-center justify-center rounded transition-colors"
                style={{
                  width: 32,
                  height: 32,
                  margin: "0 auto",
                  background: isActive ? "rgba(96,165,250,0.2)" : "transparent",
                  color: isActive ? "#60a5fa" : "rgba(255,255,255,0.5)",
                  fontSize: 16,
                  lineHeight: 1,
                  border: isActive ? "1px solid rgba(96,165,250,0.3)" : "1px solid transparent",
                }}
                title={`${tool.label} (${tool.shortcut})`}
              >
                {tool.icon}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
