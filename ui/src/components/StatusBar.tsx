import { useMapStore } from "../store/map-store.js";

const STATE_LABELS: Record<string, { label: string; color: string }> = {
  disconnected: { label: "Disconnected", color: "text-gray-500" },
  connecting: { label: "Connecting...", color: "text-yellow-400" },
  connected: { label: "Connected", color: "text-green-400" },
  error: { label: "Error", color: "text-red-400" },
};

export function StatusBar() {
  const connectionState = useMapStore((s) => s.connectionState);
  const scene = useMapStore((s) => s.scene);
  const camera = useMapStore((s) => s.camera);
  const selectedTokenId = useMapStore((s) => s.selectedTokenId);
  const activeTool = useMapStore((s) => s.activeTool);

  const info = STATE_LABELS[connectionState] ?? STATE_LABELS.disconnected;

  const selectedToken = scene?.tokens.find((t) => t.id === selectedTokenId);

  return (
    <div className="flex items-center gap-4 px-3 py-1.5 bg-gray-900 border-t border-gray-800 text-xs shrink-0">
      {/* Connection state */}
      <span className={info.color}>
        <span className="inline-block w-2 h-2 rounded-full mr-1" style={{
          backgroundColor: connectionState === "connected" ? "#22c55e" : connectionState === "error" ? "#ef4444" : connectionState === "connecting" ? "#eab308" : "#6b7280"
        }} />
        {info.label}
      </span>

      {scene && (
        <span className="text-gray-500">
          Scene: <span className="text-gray-300">{scene.name}</span>
          {" | "}Tokens: {scene.tokens.length} | Walls: {scene.walls.length} | v{scene.version}
        </span>
      )}

      {selectedToken && (
        <span className="text-gray-400">
          Selected: <span className="text-blue-300">{selectedToken.label}</span> ({selectedToken.x}, {selectedToken.y})
        </span>
      )}

      <div className="flex-1" />

      <span className="text-gray-600">
        Tool: {activeTool} | Zoom: {(camera.zoom * 100).toFixed(0)}%
      </span>
    </div>
  );
}
