/**
 * CommandBar — Text command input for MCP map interaction.
 *
 * Docked at the bottom of the map viewport. Sends TEXT_COMMAND intents to
 * the MCP server which parses and executes them server-side.
 *
 * Supported commands:
 *   /spawn Name [#color] [x y z]
 *   /fly on|off
 *   /block x y z
 *   /unblock x y z
 *   /tp x y z
 *
 * Shows the last 5 command results as a scrolling log above the input.
 */

import { useState, useRef, useCallback, useEffect, type KeyboardEvent } from "react";
import { useMap3dStore } from "../store/map3dStore.js";
import type { McpClient } from "../lib/mcpClient.js";
import { parseFxCommand } from "../lib/fxCommandParser.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface CommandLogEntry {
  id: number;
  input: string;
  result: "ok" | "error";
  message: string;
  timestamp: number;
}

export interface CommandBarProps {
  mcpClient: McpClient | null;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MAX_LOG_ENTRIES = 5;
const PLACEHOLDER = "Type /help for commands. /terrain, /fog, /fx, /ping, /spawn, /z ...";

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

let nextLogId = 1;

const LOG_HIDE_DELAY_MS = 4000;

export function CommandBar({ mcpClient }: CommandBarProps) {
  const [input, setInput] = useState("");
  const [log, setLog] = useState<CommandLogEntry[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [logVisible, setLogVisible] = useState(false);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-hide log after idle
  const resetHideTimer = useCallback(() => {
    setLogVisible(true);
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => setLogVisible(false), LOG_HIDE_DELAY_MS);
  }, []);

  // Show log when typing
  const isTyping = input.length > 0;
  useEffect(() => {
    if (isTyping) {
      setLogVisible(true);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    }
  }, [isTyping]);

  const selectedId = useMap3dStore((s) => s.selectedId);
  const setZ = useMap3dStore((s) => s.setZ);
  const selectToken = useMap3dStore((s) => s.selectToken);
  const effects = useMap3dStore((s) => s.effects);
  const zSlice = useMap3dStore((s) => s.zSlice);
  const meta = useMap3dStore((s) => s.meta);

  const appendLog = useCallback((entry: Omit<CommandLogEntry, "id" | "timestamp">) => {
    setLog((prev) => {
      const next = [
        ...prev,
        { ...entry, id: nextLogId++, timestamp: Date.now() },
      ];
      return next.slice(-MAX_LOG_ENTRIES);
    });
    resetHideTimer();
  }, [resetHideTimer]);

  const submitCommand = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      // Push to history
      setHistory((prev) => {
        const filtered = prev.filter((h) => h !== trimmed);
        return [...filtered, trimmed].slice(-50);
      });
      setHistoryIdx(-1);

      // -------------------------------------------------------------------
      // Client-side command interception: /fx, /measure, /z, /focus
      // -------------------------------------------------------------------
      const parsed = parseFxCommand(trimmed);
      if (parsed) {
        switch (parsed.type) {
          case "set_z":
            setZ(parsed.z);
            appendLog({ input: trimmed, result: "ok", message: `Z-slice set to ${parsed.z}` });
            return;

          case "focus":
            selectToken(parsed.tokenId);
            appendLog({ input: trimmed, result: "ok", message: `Focused on ${parsed.tokenId}` });
            return;

          case "measure":
            appendLog({
              input: trimmed,
              result: "ok",
              message: `Distance: ${parsed.distance} cells (${Math.round(parsed.distance * 5)}ft)`,
            });
            return;

          case "create_effect": {
            if (!mcpClient) {
              appendLog({ input: trimmed, result: "error", message: "Not connected" });
              return;
            }
            const { opId, promise } = mcpClient.sendIntent("CREATE_EFFECT", parsed.payload as Record<string, unknown>);
            if (!opId) {
              try { await promise; } catch (err: unknown) {
                appendLog({ input: trimmed, result: "error", message: err instanceof Error ? err.message : "Error" });
              }
              return;
            }
            try {
              const ack = await promise;
              appendLog({ input: trimmed, result: ack.accepted ? "ok" : "error", message: ack.accepted ? "Effect created" : (ack.reason ?? "Rejected") });
            } catch (err: unknown) {
              appendLog({ input: trimmed, result: "error", message: err instanceof Error ? err.message : "Error" });
            }
            return;
          }

          case "delete_effect": {
            if (!mcpClient) {
              appendLog({ input: trimmed, result: "error", message: "Not connected" });
              return;
            }
            const { opId, promise } = mcpClient.sendIntent("DELETE_EFFECT", parsed.payload as Record<string, unknown>);
            if (!opId) {
              try { await promise; } catch (err: unknown) {
                appendLog({ input: trimmed, result: "error", message: err instanceof Error ? err.message : "Error" });
              }
              return;
            }
            try {
              const ack = await promise;
              appendLog({ input: trimmed, result: ack.accepted ? "ok" : "error", message: ack.accepted ? "Effect deleted" : (ack.reason ?? "Not found") });
            } catch (err: unknown) {
              appendLog({ input: trimmed, result: "error", message: err instanceof Error ? err.message : "Error" });
            }
            return;
          }

          case "clear_effects": {
            if (!mcpClient) {
              appendLog({ input: trimmed, result: "error", message: "Not connected" });
              return;
            }
            // Delete all currently known effects
            const ids = Object.keys(effects);
            if (ids.length === 0) {
              appendLog({ input: trimmed, result: "ok", message: "No active effects" });
              return;
            }
            let deleted = 0;
            for (const id of ids) {
              try {
                const { promise } = mcpClient.sendIntent("DELETE_EFFECT", { id });
                const ack = await promise;
                if (ack.accepted) deleted++;
              } catch { /* continue */ }
            }
            appendLog({ input: trimmed, result: "ok", message: `Cleared ${deleted}/${ids.length} effects` });
            return;
          }

          case "terrain_paint": {
            if (!mcpClient) {
              appendLog({ input: trimmed, result: "error", message: "Not connected" });
              return;
            }
            const { promise } = mcpClient.sendIntent("PAINT_TERRAIN", {
              z: zSlice,
              terrainType: parsed.terrainType,
              mode: "brush",
              cells: parsed.cells,
            });
            try {
              const ack = await promise;
              appendLog({ input: trimmed, result: ack.accepted ? "ok" : "error", message: ack.accepted ? `Painted ${parsed.cells.length} cell(s) with terrain ${parsed.terrainType}` : (ack.reason ?? "Rejected") });
            } catch (err: unknown) {
              appendLog({ input: trimmed, result: "error", message: err instanceof Error ? err.message : "Error" });
            }
            return;
          }

          case "fog_paint": {
            if (!mcpClient) {
              appendLog({ input: trimmed, result: "error", message: "Not connected" });
              return;
            }
            const { promise } = mcpClient.sendIntent("FOG_PAINT", {
              z: zSlice,
              visibility: parsed.visibility,
              mode: "brush",
              cells: parsed.cells,
            });
            try {
              const ack = await promise;
              appendLog({ input: trimmed, result: ack.accepted ? "ok" : "error", message: ack.accepted ? `${parsed.visibility === "reveal" ? "Revealed" : "Hid"} ${parsed.cells.length} cell(s)` : (ack.reason ?? "Rejected") });
            } catch (err: unknown) {
              appendLog({ input: trimmed, result: "error", message: err instanceof Error ? err.message : "Error" });
            }
            return;
          }

          case "ping": {
            if (!mcpClient) {
              appendLog({ input: trimmed, result: "error", message: "Not connected" });
              return;
            }
            const { promise } = mcpClient.sendIntent("PING_CELL", {
              cell: parsed.cell,
              style: parsed.style,
            });
            try {
              const ack = await promise;
              appendLog({ input: trimmed, result: ack.accepted ? "ok" : "error", message: ack.accepted ? `Pinged (${parsed.cell.x},${parsed.cell.y},${parsed.cell.z})` : (ack.reason ?? "Rejected") });
            } catch (err: unknown) {
              appendLog({ input: trimmed, result: "error", message: err instanceof Error ? err.message : "Error" });
            }
            return;
          }

          case "obstacle_add": {
            if (!mcpClient) {
              appendLog({ input: trimmed, result: "error", message: "Not connected" });
              return;
            }
            const { promise } = mcpClient.sendIntent("CREATE_OBSTACLE", {
              pos: parsed.pos,
              size: parsed.size,
              kind: parsed.kind,
            });
            try {
              const ack = await promise;
              appendLog({ input: trimmed, result: ack.accepted ? "ok" : "error", message: ack.accepted ? "Obstacle created" : (ack.reason ?? "Rejected") });
            } catch (err: unknown) {
              appendLog({ input: trimmed, result: "error", message: err instanceof Error ? err.message : "Error" });
            }
            return;
          }

          case "obstacle_delete": {
            if (!mcpClient) {
              appendLog({ input: trimmed, result: "error", message: "Not connected" });
              return;
            }
            const { promise } = mcpClient.sendIntent("DELETE_OBSTACLE", { id: parsed.id });
            try {
              const ack = await promise;
              appendLog({ input: trimmed, result: ack.accepted ? "ok" : "error", message: ack.accepted ? "Obstacle deleted" : (ack.reason ?? "Not found") });
            } catch (err: unknown) {
              appendLog({ input: trimmed, result: "error", message: err instanceof Error ? err.message : "Error" });
            }
            return;
          }

          case "terrain_carpet": {
            if (!mcpClient) {
              appendLog({ input: trimmed, result: "error", message: "Not connected" });
              return;
            }
            const tFrom = parsed.all ? { x: 0, y: 0, z: 0 } : parsed.from;
            const tTo = parsed.all ? { x: meta.w - 1, y: meta.h - 1, z: meta.d - 1 } : parsed.to;
            let tTotal = 0;
            for (let z = tFrom.z; z <= tTo.z; z++) {
              const cells: { x: number; y: number }[] = [];
              for (let y = tFrom.y; y <= tTo.y; y++) {
                for (let x = tFrom.x; x <= tTo.x; x++) {
                  cells.push({ x, y });
                }
              }
              if (cells.length > 0) {
                mcpClient.sendIntent("PAINT_TERRAIN", {
                  z,
                  terrainType: parsed.terrainType,
                  mode: "brush",
                  cells,
                });
                tTotal += cells.length;
              }
            }
            appendLog({ input: trimmed, result: "ok", message: `Carpet terrain ${parsed.terrainType} over ${tTotal} cell(s) across z=${tFrom.z}-${tTo.z}` });
            return;
          }

          case "fog_carpet": {
            if (!mcpClient) {
              appendLog({ input: trimmed, result: "error", message: "Not connected" });
              return;
            }
            const fFrom = parsed.all ? { x: 0, y: 0, z: 0 } : parsed.from;
            const fTo = parsed.all ? { x: meta.w - 1, y: meta.h - 1, z: meta.d - 1 } : parsed.to;
            const fogVis = parsed.visibility === "cover" ? "hide" : "reveal";
            let fTotal = 0;
            for (let z = fFrom.z; z <= fTo.z; z++) {
              const cells: { x: number; y: number }[] = [];
              for (let y = fFrom.y; y <= fTo.y; y++) {
                for (let x = fFrom.x; x <= fTo.x; x++) {
                  cells.push({ x, y });
                }
              }
              if (cells.length > 0) {
                mcpClient.sendIntent("FOG_PAINT", {
                  z,
                  visibility: fogVis,
                  mode: "brush",
                  cells,
                });
                fTotal += cells.length;
              }
            }
            appendLog({ input: trimmed, result: "ok", message: `Fog ${parsed.visibility} over ${fTotal} cell(s) across z=${fFrom.z}-${fTo.z}` });
            return;
          }

          case "resize_map": {
            if (!mcpClient) {
              appendLog({ input: trimmed, result: "error", message: "Not connected" });
              return;
            }
            const { promise } = mcpClient.sendIntent("RESIZE_MAP", {
              w: parsed.w,
              h: parsed.h,
              d: parsed.d,
            });
            try {
              const ack = await promise;
              appendLog({ input: trimmed, result: ack.accepted ? "ok" : "error", message: ack.accepted ? `Map resized to ${parsed.w}x${parsed.h}x${parsed.d}` : (ack.reason ?? "Rejected") });
            } catch (err: unknown) {
              appendLog({ input: trimmed, result: "error", message: err instanceof Error ? err.message : "Error" });
            }
            return;
          }

          case "help": {
            const helpLines = [
              "Server: /spawn Name [#color] [x y z], /fly on|off, /block x y z, /unblock x y z, /tp x y z",
              "Paint: /terrain <0-15> <x y> [...], /fog reveal|hide <x y> [...]",
              "Carpet: /terrain carpet <0-15> x1 y1 z1 x2 y2 z2 | all",
              "Carpet: /fog cover|reveal x1 y1 z1 x2 y2 z2 | all",
              "FX: /fx sphere|ring|cone|line|box|impact|teleport|melee|point|cylinder <palette> ...",
              "FX mgmt: /fx delete <id>, /fx clear",
              "QoL: /ping <x y> [z] [danger|info], /obstacle add|delete, /resize w h [d]",
              "View: /z <level>, /focus <tokenId>, /measure from <x y z> to <x y z>",
            ];
            for (const line of helpLines) {
              appendLog({ input: "", result: "ok", message: line });
            }
            return;
          }
        }
      }

      // -------------------------------------------------------------------
      // Fall through to server TEXT_COMMAND
      // -------------------------------------------------------------------
      if (!mcpClient) {
        appendLog({ input: trimmed, result: "error", message: "Not connected to server" });
        return;
      }

      const { opId, promise } = mcpClient.sendIntent("TEXT_COMMAND", {
        text: trimmed,
        selectedTokenId: selectedId ?? undefined,
      });

      if (!opId) {
        try {
          await promise;
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : "Unknown error";
          appendLog({ input: trimmed, result: "error", message: msg });
        }
        return;
      }

      try {
        const ack = await promise;
        if (ack.accepted) {
          appendLog({ input: trimmed, result: "ok", message: "OK" });
        } else {
          // Server may attach a human-readable `message` alongside the enum `reason`
          const msg = (ack as Record<string, unknown>).message as string | undefined;
          const reason = msg ?? ack.reason ?? "Rejected";
          appendLog({ input: trimmed, result: "error", message: reason });
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Unknown error";
        appendLog({ input: trimmed, result: "error", message: msg });
      }
    },
    [mcpClient, selectedId, effects, zSlice, meta, setZ, selectToken, appendLog]
  );

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        e.preventDefault();
        submitCommand(input);
        setInput("");
        return;
      }

      // Command history navigation
      if (e.key === "ArrowUp") {
        e.preventDefault();
        if (history.length === 0) return;
        const newIdx = historyIdx === -1 ? history.length - 1 : Math.max(0, historyIdx - 1);
        setHistoryIdx(newIdx);
        setInput(history[newIdx]);
        return;
      }

      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (historyIdx === -1) return;
        const newIdx = historyIdx + 1;
        if (newIdx >= history.length) {
          setHistoryIdx(-1);
          setInput("");
        } else {
          setHistoryIdx(newIdx);
          setInput(history[newIdx]);
        }
        return;
      }

      // Escape clears input and blurs
      if (e.key === "Escape") {
        setInput("");
        setHistoryIdx(-1);
        inputRef.current?.blur();
      }
    },
    [input, history, historyIdx, submitCommand]
  );

  return (
    <div
      className="absolute bottom-0 left-0 right-0 z-20 pointer-events-none"
      style={{ maxWidth: "100%" }}
    >
      <div className="pointer-events-auto mx-auto" style={{ maxWidth: 640, padding: "0 12px 8px" }}>
        {/* Log entries — auto-hide after idle, reappear on typing or new command */}
        {log.length > 0 && (logVisible || isTyping) && (
          <div
            className="mb-1 rounded-t-md overflow-hidden transition-opacity duration-300"
            style={{
              background: "rgba(10, 10, 20, 0.85)",
              backdropFilter: "blur(8px)",
              fontSize: 12,
              fontFamily: "monospace",
              opacity: (logVisible || isTyping) ? 1 : 0,
            }}
          >
            {log.map((entry) => (
              <div
                key={entry.id}
                className="px-3 py-1 flex gap-2 items-baseline"
                style={{
                  borderBottom: "1px solid rgba(255,255,255,0.05)",
                  color: entry.result === "ok" ? "#4ade80" : "#f87171",
                }}
              >
                <span style={{ color: "rgba(255,255,255,0.4)", flexShrink: 0 }}>
                  &gt;
                </span>
                <span style={{ color: "rgba(255,255,255,0.7)" }}>{entry.input}</span>
                <span style={{ marginLeft: "auto", flexShrink: 0 }}>
                  {entry.result === "ok" ? "✓" : "✗"} {entry.message}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Input */}
        <div
          className="flex items-center rounded-md overflow-hidden"
          style={{
            background: "rgba(10, 10, 20, 0.9)",
            backdropFilter: "blur(8px)",
            border: "1px solid rgba(255,255,255,0.1)",
          }}
        >
          <span
            className="px-3 select-none"
            style={{ color: "rgba(255,255,255,0.3)", fontFamily: "monospace", fontSize: 14 }}
          >
            &gt;
          </span>
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setHistoryIdx(-1);
            }}
            onKeyDown={onKeyDown}
            placeholder={PLACEHOLDER}
            className="flex-1 bg-transparent border-none outline-none py-2 pr-3"
            style={{
              color: "rgba(255,255,255,0.9)",
              fontFamily: "monospace",
              fontSize: 14,
              caretColor: "#60a5fa",
            }}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
      </div>
    </div>
  );
}
