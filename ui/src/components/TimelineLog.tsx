/**
 * TimelineLog — Scrolling event log panel showing recent map events.
 *
 * Displays the last N timeline entries (moves, effects, obstacles, fog edits,
 * pings) in a compact list. Docked at the bottom-right of the viewport.
 */

import { useMap3dStore, type TimelineEntry } from "../store/map3dStore.js";

// ---------------------------------------------------------------------------
// Icon mapping by event kind
// ---------------------------------------------------------------------------

const KIND_ICONS: Record<string, string> = {
  fx_created: "\u2728",
  fx_deleted: "\u2715",
  ping: "\u25C9",
  move: "\u2192",
  obstacle: "\u25A3",
  terrain: "\u25A8",
  fog: "\u2601",
  default: "\u2022",
};

function iconFor(kind: string): string {
  return KIND_ICONS[kind] ?? KIND_ICONS.default;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function TimelineLog() {
  const timeline = useMap3dStore((s) => s.timeline);

  if (timeline.length === 0) return null;

  return (
    <div
      className="absolute bottom-14 right-2 z-20 pointer-events-auto"
      style={{
        width: 260,
        maxHeight: 200,
        overflowY: "auto",
        background: "rgba(10, 10, 20, 0.85)",
        backdropFilter: "blur(8px)",
        borderRadius: 6,
        border: "1px solid rgba(255,255,255,0.08)",
        fontSize: 11,
        fontFamily: "monospace",
        color: "rgba(255,255,255,0.6)",
      }}
    >
      <div
        className="px-2 py-1 sticky top-0"
        style={{
          background: "rgba(10, 10, 20, 0.95)",
          borderBottom: "1px solid rgba(255,255,255,0.06)",
          fontSize: 10,
          textTransform: "uppercase",
          letterSpacing: "0.05em",
          color: "rgba(255,255,255,0.35)",
        }}
      >
        Event Log
      </div>
      {timeline
        .slice()
        .reverse()
        .map((entry: TimelineEntry) => {
          const age = Math.round((Date.now() - entry.ts) / 1000);
          const ageStr = age < 60 ? `${age}s` : `${Math.floor(age / 60)}m`;
          return (
            <div
              key={entry.id}
              className="px-2 py-0.5 flex items-center gap-1.5"
              style={{ borderBottom: "1px solid rgba(255,255,255,0.03)" }}
            >
              <span style={{ fontSize: 12, flexShrink: 0 }}>{iconFor(entry.kind)}</span>
              <span className="flex-1 truncate">{entry.summary}</span>
              <span
                style={{
                  flexShrink: 0,
                  fontSize: 10,
                  color: "rgba(255,255,255,0.25)",
                }}
              >
                {ageStr}
              </span>
            </div>
          );
        })}
    </div>
  );
}
