/**
 * FxCollisionHUD — Overlay that displays FX collision notifications.
 * Separate from the event log and command chat per design requirements.
 * Auto-dismisses after 4 seconds. Positioned bottom-center of viewport.
 */

import { useMap3dStore } from "../store/map3dStore.js";

const PALETTE_COLORS: Record<string, string> = {
  fire: "#f97316",
  ice: "#38bdf8",
  lightning: "#facc15",
  poison: "#22c55e",
  necrotic: "#a855f7",
  radiant: "#fbbf24",
  force: "#818cf8",
  thunder: "#6366f1",
  acid: "#84cc16",
  psychic: "#ec4899",
};

export function FxCollisionHUD() {
  const collisions = useMap3dStore((s) => s.fxCollisions);
  const dismiss = useMap3dStore((s) => s.dismissFxCollision);

  if (collisions.length === 0) return null;

  return (
    <div
      className="absolute bottom-16 left-1/2 z-40 flex flex-col gap-1 pointer-events-auto"
      style={{ transform: "translateX(-50%)", maxWidth: 400 }}
    >
      {collisions.map((note) => {
        const accentColor = PALETTE_COLORS[note.palette] ?? "#f87171";
        return (
          <div
            key={note.id}
            className="flex items-center gap-2 rounded-md px-3 py-2 animate-pulse"
            style={{
              background: `rgba(0,0,0,0.85)`,
              border: `1px solid ${accentColor}`,
              boxShadow: `0 0 12px ${accentColor}40`,
              fontFamily: "system-ui, -apple-system, sans-serif",
            }}
          >
            <div
              className="rounded-full shrink-0"
              style={{
                width: 8,
                height: 8,
                background: accentColor,
                boxShadow: `0 0 6px ${accentColor}`,
              }}
            />
            <span style={{ fontSize: 12, color: accentColor, fontWeight: 600 }}>
              {note.tokenName}
            </span>
            <span style={{ fontSize: 11, color: "rgba(255,255,255,0.6)" }}>
              hit by
            </span>
            <span style={{ fontSize: 12, color: accentColor, fontWeight: 500 }}>
              {note.effectKind}
            </span>
            <button
              onClick={() => dismiss(note.id)}
              className="ml-auto opacity-40 hover:opacity-100 transition-opacity"
              style={{ fontSize: 12, color: "rgba(255,255,255,0.5)", lineHeight: 1 }}
            >
              x
            </button>
          </div>
        );
      })}
    </div>
  );
}
