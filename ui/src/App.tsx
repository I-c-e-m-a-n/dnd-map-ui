import { useEffect } from "react";
import { useMapStore } from "./store/map-store.js";
import { MapCanvas } from "./components/MapCanvas.js";
import { Toolbar } from "./components/Toolbar.js";
import { StatusBar } from "./components/StatusBar.js";

export function App() {
  const connect = useMapStore((s) => s.connect);
  const connectionState = useMapStore((s) => s.connectionState);

  useEffect(() => {
    const wsUrl =
      import.meta.env.VITE_WS_URL ?? "ws://localhost:9090";
    connect(wsUrl);
  }, [connect]);

  return (
    <div className="flex flex-col h-screen w-screen bg-gray-950">
      <Toolbar />
      <div className="flex-1 relative overflow-hidden">
        {connectionState === "connecting" && (
          <div className="absolute inset-0 flex items-center justify-center z-50 bg-gray-950/80">
            <p className="text-gray-400 text-lg">Connecting to map server...</p>
          </div>
        )}
        {connectionState === "error" && (
          <div className="absolute inset-0 flex items-center justify-center z-50 bg-gray-950/80">
            <div className="text-center">
              <p className="text-red-400 text-lg mb-2">Connection failed</p>
              <button
                onClick={() => connect(import.meta.env.VITE_WS_URL ?? "ws://localhost:9090")}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded text-sm"
              >
                Retry
              </button>
            </div>
          </div>
        )}
        <MapCanvas />
      </div>
      <StatusBar />
    </div>
  );
}
