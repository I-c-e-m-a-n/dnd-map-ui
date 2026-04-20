import { useMapStore, type ActiveTool } from "../store/map-store.js";

const TOOLS: { id: ActiveTool; label: string; key: string }[] = [
  { id: "select", label: "Select", key: "V" },
  { id: "token_add", label: "Add Token", key: "T" },
  { id: "ping", label: "Ping", key: "P" },
];

export function Toolbar() {
  const activeTool = useMapStore((s) => s.activeTool);
  const setTool = useMapStore((s) => s.setTool);
  const sceneList = useMapStore((s) => s.sceneList);
  const scene = useMapStore((s) => s.scene);
  const loadScene = useMapStore((s) => s.loadScene);
  const resetCamera = useMapStore((s) => s.resetCamera);
  const selectedTokenId = useMapStore((s) => s.selectedTokenId);
  const removeToken = useMapStore((s) => s.removeToken);

  return (
    <div className="flex items-center gap-2 px-3 py-2 bg-gray-900 border-b border-gray-800 shrink-0">
      {/* Scene selector */}
      <select
        value={scene?.id ?? ""}
        onChange={(e) => {
          if (e.target.value) loadScene(e.target.value);
        }}
        className="bg-gray-800 text-gray-200 text-sm rounded px-2 py-1 border border-gray-700 focus:outline-none focus:border-blue-500"
      >
        <option value="" disabled>
          Select scene...
        </option>
        {sceneList.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>

      <div className="w-px h-6 bg-gray-700" />

      {/* Tool buttons */}
      {TOOLS.map((tool) => (
        <button
          key={tool.id}
          onClick={() => setTool(tool.id)}
          className={`px-3 py-1 text-sm rounded transition-colors ${
            activeTool === tool.id
              ? "bg-blue-600 text-white"
              : "bg-gray-800 text-gray-400 hover:bg-gray-700 hover:text-gray-200"
          }`}
          title={`${tool.label} (${tool.key})`}
        >
          {tool.label}
        </button>
      ))}

      <div className="w-px h-6 bg-gray-700" />

      {/* Actions */}
      <button
        onClick={resetCamera}
        className="px-3 py-1 text-sm rounded bg-gray-800 text-gray-400 hover:bg-gray-700 hover:text-gray-200"
        title="Reset camera"
      >
        Reset View
      </button>

      {selectedTokenId && (
        <button
          onClick={() => removeToken(selectedTokenId)}
          className="px-3 py-1 text-sm rounded bg-red-900/60 text-red-300 hover:bg-red-800 hover:text-red-100"
          title="Delete selected token"
        >
          Delete Token
        </button>
      )}

      <div className="flex-1" />

      <span className="text-xs text-gray-500">D&amp;D Map MVP</span>
    </div>
  );
}
