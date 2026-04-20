/**
 * HoverHUD — Displays cell coordinates, token info, and effect info
 * at the hovered cell position. Positioned at top-left of the viewport.
 *
 * Also shows "selection breadcrumbs" for the currently selected token.
 */

import { useMap3dStore } from "../store/map3dStore.js";

const HUD_STYLE: React.CSSProperties = {
  position: "absolute",
  top: 8,
  left: 8,
  zIndex: 20,
  pointerEvents: "none",
  background: "rgba(10, 10, 20, 0.8)",
  backdropFilter: "blur(6px)",
  borderRadius: 5,
  padding: "4px 8px",
  border: "1px solid rgba(255,255,255,0.06)",
  fontFamily: "monospace",
  fontSize: 11,
  color: "rgba(255,255,255,0.6)",
  lineHeight: 1.5,
  maxWidth: 220,
};

export function HoverHUD() {
  const hoverCell = useMap3dStore((s) => s.hoverCell);
  const selectedId = useMap3dStore((s) => s.selectedId);
  const byId = useMap3dStore((s) => s.byId);
  const effects = useMap3dStore((s) => s.effects);
  const zSlice = useMap3dStore((s) => s.zSlice);

  const selectedToken = selectedId ? byId[selectedId] : null;

  // Find token at hover cell
  const hoverToken = hoverCell
    ? Object.values(byId).find(
        (t) => t.pos.x === hoverCell.x && t.pos.y === hoverCell.y && t.pos.z === hoverCell.z
      )
    : null;

  // Find effects at hover cell
  const hoverEffects = hoverCell
    ? Object.values(effects).filter((e) => {
        const pos = e.anchor.pos;
        return pos && pos.x === hoverCell.x && pos.y === hoverCell.y && pos.z === hoverCell.z;
      })
    : [];

  const hasContent = hoverCell || selectedToken;
  if (!hasContent) return null;

  return (
    <div style={HUD_STYLE}>
      {/* Selection breadcrumbs */}
      {selectedToken && (
        <div style={{ color: selectedToken.color, marginBottom: hoverCell ? 4 : 0 }}>
          <span style={{ fontWeight: 600 }}>{selectedToken.name}</span>
          <span style={{ color: "rgba(255,255,255,0.35)", marginLeft: 4 }}>
            ({selectedToken.pos.x},{selectedToken.pos.y},{selectedToken.pos.z})
          </span>
          {selectedToken.fly && (
            <span style={{ color: "rgba(96,165,250,0.6)", marginLeft: 4 }}>FLY</span>
          )}
        </div>
      )}

      {/* Hover cell info */}
      {hoverCell && (
        <div>
          <span style={{ color: "rgba(255,255,255,0.4)" }}>
            Cell ({hoverCell.x},{hoverCell.y},{hoverCell.z})
          </span>
          {hoverToken && hoverToken.id !== selectedId && (
            <div style={{ color: hoverToken.color }}>
              {hoverToken.name}
            </div>
          )}
          {hoverEffects.length > 0 && (
            <div style={{ color: "rgba(160,100,255,0.7)" }}>
              {hoverEffects.map((e) => e.kind).join(", ")}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
