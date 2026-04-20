/**
 * MapsMVP — Full-page mini engine layout composing all map components.
 *
 * Layout:
 *   ┌──────────── MapTopbar ─────────────┐
 *   │ Toolbar │  MapCanvas3D   │Inspector │
 *   │  (left) │   (center)     │ (right)  │
 *   │         │                │          │
 *   │         │  CommandBar    │          │
 *   └─────────┴────────────────┴──────────┘
 *
 * Connects to MCP server on mount, attaches keyboard movement handlers,
 * and provides mcpClient to all child components.
 */

import { useRef, useEffect, useState, useCallback } from "react";
import { McpClient, type McpClientEvent, type McpConnectionState } from "../lib/mcpClient.js";
import { useMap3dStore, type ConnectionStatus } from "../store/map3dStore.js";
import { MapScene3D, type MapScene3DHandle } from "../components/MapScene3D.js";
import { MapTopbar } from "../components/MapTopbar.js";
import { MapToolbar } from "../components/MapToolbar.js";
import { MapInspector } from "../components/MapInspector.js";
import { CommandBar } from "../components/CommandBar.js";
// ActionTray removed — FX tools now in left toolbar + inspector
import { TimelineLog } from "../components/TimelineLog.js";
import { HoverHUD } from "../components/HoverHUD.js";
import { FxCollisionHUD } from "../components/FxCollisionHUD.js";
import { ConditionNoticeHUD } from "../components/ConditionNoticeHUD.js";
import { MapPerfPanel } from "../components/MapPerfPanel.js";
import { attachKeyHandlers } from "../lib/keyboardMovement.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Map McpConnectionState to store's ConnectionStatus. */
function toStoreStatus(s: McpConnectionState): ConnectionStatus {
  switch (s) {
    case "connecting":
    case "hello_sent":
      return "connecting";
    case "connected":
      return "connected";
    case "reconnecting":
      return "reconnecting";
    case "disconnected":
    default:
      return "disconnected";
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function MapsMVP() {
  const canvasHandle = useRef<MapScene3DHandle>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [mcpClient, setMcpClient] = useState<McpClient | null>(null);

  // Mobile panel toggles
  const [showMobileToolbar, setShowMobileToolbar] = useState(false);
  const [showMobileInspector, setShowMobileInspector] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [showPerfPanel, setShowPerfPanel] = useState(false);

  // Detect mobile viewport
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 768px)");
    const handler = (e: MediaQueryListEvent | MediaQueryList) => setIsMobile(e.matches);
    handler(mq);
    mq.addEventListener("change", handler as any);
    return () => mq.removeEventListener("change", handler as any);
  }, []);

  const toasts = useMap3dStore((s) => s.toasts);
  const dismissToast = useMap3dStore((s) => s.dismissToast);

  // -------------------------------------------------------------------------
  // MCP client lifecycle
  // -------------------------------------------------------------------------
  useEffect(() => {
    // Derive WS URL: if env var is set, use it. Otherwise, auto-detect:
    // - localhost → direct connection to MCP server on port 9090
    // - remote (ngrok, LAN IP, etc.) → use vite proxy path /ws on the page origin
    let wsUrl = import.meta.env.VITE_MCP_WS_URL as string | undefined;
    if (!wsUrl) {
      const loc = window.location;
      const isLocal = loc.hostname === "localhost" || loc.hostname === "127.0.0.1";
      if (isLocal) {
        wsUrl = "ws://localhost:9090";
      } else {
        const proto = loc.protocol === "https:" ? "wss:" : "ws:";
        wsUrl = `${proto}//${loc.host}/ws`;
      }
    }

    const client = new McpClient({
      clientId: `mvp-${Date.now().toString(36)}`,
    });

    const unsub = client.subscribe((event: McpClientEvent) => {
      const store = useMap3dStore.getState();

      switch (event.type) {
        case "state_change":
          if (event.connectionState) {
            store.setConnectionStatus(toStoreStatus(event.connectionState));
          }
          break;

        case "snapshot":
          // Prefer the full 3D gameState if the server provides it.
          // Falls back to v0 Scene dimensions with empty tokens/blocked.
          if (event.gameState) {
            store.applySnapshot(event.gameState);
          } else if (event.snapshot) {
            const scene = event.snapshot;
            store.applySnapshot({
              meta: {
                w: scene.grid.cols,
                h: scene.grid.rows,
                d: 4,
              },
              tokens: [],
              blocked: [],
            });
          }
          break;

        case "patch":
          if (event.patch) {
            store.applyPatch(event.patch);
          }
          break;

        case "error":
          if (event.error) {
            store.showToast("error", event.error.message);
          }
          break;

        // -- v2 domain events --------------------------------------------------

        case "terrain_patch":
          if (event.terrainPatch) {
            store.applyTerrainPatch(event.terrainPatch.z, event.terrainPatch.updates);
          }
          break;

        case "fog_patch":
          if (event.fogPatch) {
            store.applyFogPatch(event.fogPatch.z, event.fogPatch.updates);
          }
          break;

        case "obstacle_created":
          if (event.obstacle) {
            store.applyObstacleCreated(event.obstacle as any);
          }
          break;

        case "obstacle_updated":
          if (event.obstacle) {
            store.applyObstacleUpdated(event.obstacle as any);
          }
          break;

        case "obstacle_deleted":
          if (event.obstacleId) {
            store.applyObstacleDeleted(event.obstacleId);
          }
          break;

        case "map_resized":
          if (event.mapMeta) {
            store.applyMapResized(event.mapMeta);
          }
          break;

        case "token_moved":
          if (event.tokenMoved) {
            // Token position already handled via PATCH; TOKEN_MOVED is informational.
            // Could trigger jump animation in the future.
          }
          break;

        case "pinged":
          if (event.ping) {
            store.addPing(event.ping.at, event.ping.style, event.ping.by);
            store.appendTimeline("ping", `Ping at (${event.ping.at.x},${event.ping.at.y},${event.ping.at.z})`);
          }
          break;

        // -- Effect domain events -----------------------------------------------

        case "effect_created":
          if (event.effect) {
            store.applyEffectCreated(event.effect);
            store.appendTimeline("fx_created", `Effect "${event.effect.kind}" created`);
          }
          break;

        case "effect_updated":
          if (event.effect) {
            store.applyEffectUpdated(event.effect);
          }
          break;

        case "effect_deleted":
          if (event.effectId) {
            store.applyEffectDeleted(event.effectId);
            const reason = event.effectDeleteReason === "expired" ? " (expired)" : "";
            store.appendTimeline("fx_deleted", `Effect removed${reason}`);
          }
          break;

        // -- Condition notices ---------------------------------------------------

        case "notice":
          if (event.notice) {
            store.addNotice(event.notice);
            store.appendTimeline("notice", event.notice.message);
          }
          break;
      }
    });

    client.connect(wsUrl);
    setMcpClient(client);

    return () => {
      unsub();
      client.close();
      setMcpClient(null);
    };
  }, []);

  // -------------------------------------------------------------------------
  // Keyboard movement
  // -------------------------------------------------------------------------
  useEffect(() => {
    // Attach to window so keyboard movement works even when pointer lock is
    // active (first-person mode) and the viewport div doesn't have focus.
    const handle = attachKeyHandlers(window, mcpClient);
    return () => handle.detach();
  }, [mcpClient]);

  // -------------------------------------------------------------------------
  // Ctrl+Shift+P — toggle Map Perf debug panel
  // -------------------------------------------------------------------------
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        setShowPerfPanel((v) => !v);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // -------------------------------------------------------------------------
  // Delete key — removes selected token, block, or obstacle
  // -------------------------------------------------------------------------
  useEffect(() => {
    const FOCUS_BLOCK = new Set(["INPUT", "TEXTAREA", "SELECT"]);
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      const el = document.activeElement;
      if (el && FOCUS_BLOCK.has(el.tagName)) return;
      if ((el as HTMLElement)?.contentEditable === "true") return;

      const store = useMap3dStore.getState();

      // Priority: selected token > selected obstacle > selected block
      if (store.selectedId && mcpClient) {
        e.preventDefault();
        const tokenName = store.byId[store.selectedId]?.name ?? store.selectedId;
        const { promise } = mcpClient.sendIntent("DELETE_TOKEN", { id: store.selectedId });
        promise.then((ack) => {
          if (ack.accepted) {
            useMap3dStore.getState().selectToken(null);
            useMap3dStore.getState().showToast("info", `Deleted token "${tokenName}"`);
          } else {
            useMap3dStore.getState().showToast("error", `Delete rejected: ${ack.reason ?? "unknown"}`);
          }
        }).catch((err: Error) => useMap3dStore.getState().showToast("error", err.message));
        return;
      }

      if (store.selectedObstacleId && mcpClient) {
        e.preventDefault();
        const obsId = store.selectedObstacleId;
        const { promise } = mcpClient.sendIntent("DELETE_OBSTACLE", { id: obsId });
        promise.then((ack) => {
          if (ack.accepted) {
            useMap3dStore.getState().selectObstacle(null);
            useMap3dStore.getState().showToast("info", `Deleted obstacle`);
          } else {
            useMap3dStore.getState().showToast("error", `Delete rejected: ${ack.reason ?? "unknown"}`);
          }
        }).catch((err: Error) => useMap3dStore.getState().showToast("error", err.message));
        return;
      }

      if (store.selectedBlockKey && mcpClient) {
        e.preventDefault();
        const [bx, by, bz] = store.selectedBlockKey.split(",").map(Number);
        const { promise } = mcpClient.sendIntent("CLEAR_BLOCK", { x: bx, y: by, z: bz });
        promise.then((ack) => {
          if (ack.accepted) {
            useMap3dStore.getState().selectBlock(null);
            useMap3dStore.getState().showToast("info", `Removed block at (${bx},${by},${bz})`);
          } else {
            useMap3dStore.getState().showToast("error", `Delete rejected: ${ack.reason ?? "unknown"}`);
          }
        }).catch((err: Error) => useMap3dStore.getState().showToast("error", err.message));
        return;
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [mcpClient]);

  // -------------------------------------------------------------------------
  // Auto-dismiss toasts after 4s
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (toasts.length === 0) return;
    const timer = setTimeout(() => {
      const oldest = toasts[0];
      if (oldest && Date.now() - oldest.ts > 3500) {
        dismissToast(oldest.id);
      }
    }, 4000);
    return () => clearTimeout(timer);
  }, [toasts, dismissToast]);

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------
  return (
    <div
      className="flex flex-col h-screen w-screen"
      style={{ background: "#0f0f19", color: "rgba(255,255,255,0.85)" }}
    >
      {/* Top bar */}
      <MapTopbar canvasRef={canvasHandle} />

      {/* Main area: toolbar + viewport + inspector */}
      <div className="flex flex-1 min-h-0">
        {/* Left tool rail — hidden on mobile, shown as overlay when toggled */}
        {isMobile ? (
          showMobileToolbar && (
            <div
              className="absolute left-0 top-10 z-50 flex flex-col"
              style={{ background: "rgba(15,15,25,0.97)", borderRight: "1px solid rgba(255,255,255,0.1)", borderRadius: "0 8px 8px 0" }}
            >
              <button
                onClick={() => setShowMobileToolbar(false)}
                className="self-end px-2 py-1"
                style={{ fontSize: 14, color: "rgba(255,255,255,0.5)" }}
              >
                x
              </button>
              <MapToolbar />
            </div>
          )
        ) : (
          <MapToolbar />
        )}

        {/* Center: canvas + command bar */}
        <div
          ref={viewportRef}
          className="flex-1 relative min-w-0"
          tabIndex={0}
          style={{ outline: "none" }}
        >
          <MapScene3D ref={canvasHandle} mcpClient={mcpClient} />
          <HoverHUD />
          <FxCollisionHUD />
          <ConditionNoticeHUD />
          <TimelineLog />
          <CommandBar mcpClient={mcpClient} />
          {showPerfPanel && <MapPerfPanel mcpClient={mcpClient} />}

          {/* Toast overlay */}
          {toasts.length > 0 && (
            <div
              className="absolute top-2 right-2 z-30 flex flex-col gap-1"
              style={{ maxWidth: 300 }}
            >
              {toasts.map((t) => (
                <div
                  key={t.id}
                  className="px-3 py-2 rounded-md text-sm flex items-center gap-2"
                  style={{
                    background:
                      t.type === "error"
                        ? "rgba(248,113,113,0.15)"
                        : t.type === "warn"
                        ? "rgba(250,204,21,0.15)"
                        : "rgba(96,165,250,0.15)",
                    border: `1px solid ${
                      t.type === "error"
                        ? "rgba(248,113,113,0.3)"
                        : t.type === "warn"
                        ? "rgba(250,204,21,0.3)"
                        : "rgba(96,165,250,0.3)"
                    }`,
                    color:
                      t.type === "error"
                        ? "#f87171"
                        : t.type === "warn"
                        ? "#facc15"
                        : "#60a5fa",
                    fontFamily: "system-ui, -apple-system, sans-serif",
                  }}
                >
                  <span className="flex-1">{t.message}</span>
                  <button
                    onClick={() => dismissToast(t.id)}
                    className="opacity-50 hover:opacity-100 transition-opacity"
                    style={{ fontSize: 14, lineHeight: 1 }}
                  >
                    x
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Mobile toggle buttons */}
        {isMobile && (
          <>
            {!showMobileToolbar && (
              <button
                onClick={() => { setShowMobileToolbar(true); setShowMobileInspector(false); }}
                className="absolute left-1 top-12 z-40 rounded-full flex items-center justify-center"
                style={{ width: 36, height: 36, background: "rgba(96,165,250,0.2)", border: "1px solid rgba(96,165,250,0.3)", color: "#60a5fa", fontSize: 16 }}
                title="Open Tools"
              >
                T
              </button>
            )}
            {!showMobileInspector && (
              <button
                onClick={() => { setShowMobileInspector(true); setShowMobileToolbar(false); }}
                className="absolute right-1 top-12 z-40 rounded-full flex items-center justify-center"
                style={{ width: 36, height: 36, background: "rgba(96,165,250,0.2)", border: "1px solid rgba(96,165,250,0.3)", color: "#60a5fa", fontSize: 16 }}
                title="Open Inspector"
              >
                I
              </button>
            )}
          </>
        )}

        {/* Right inspector — hidden on mobile, shown as overlay when toggled */}
        {isMobile ? (
          showMobileInspector && (
            <div
              className="absolute right-0 top-10 bottom-0 z-50 flex flex-col overflow-y-auto"
              style={{ width: 240, background: "rgba(15,15,25,0.97)", borderLeft: "1px solid rgba(255,255,255,0.1)" }}
            >
              <button
                onClick={() => setShowMobileInspector(false)}
                className="self-start px-2 py-1"
                style={{ fontSize: 14, color: "rgba(255,255,255,0.5)" }}
              >
                x
              </button>
              <MapInspector mcpClient={mcpClient} />
            </div>
          )
        ) : (
          <MapInspector mcpClient={mcpClient} />
        )}
      </div>
    </div>
  );
}
