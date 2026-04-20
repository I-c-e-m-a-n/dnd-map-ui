/**
 * TokenShapeDropdown — grouped, searchable dropdown for token shape selection.
 *
 * Features:
 *   - Grouped by category (Primitives, Humanoid, Creature Types, Animals, Body Plans, Utility)
 *   - Search filter across labels
 *   - Mini SVG glyph for each shape
 *   - Click outside or Escape closes dropdown
 *   - Compact layout suitable for inspector sidebar
 */

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import type { TokenShape } from "../store/map3dStore.js";
import { SHAPE_GROUPS, getShapeEntry, shapeLabel, shapeSvgPath } from "../lib/tokens/tokenShapes.js";

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface TokenShapeDropdownProps {
  value: TokenShape;
  onChange: (shape: TokenShape) => void;
}

// ---------------------------------------------------------------------------
// Mini SVG glyph component
// ---------------------------------------------------------------------------

function ShapeGlyph({ shape, size = 16 }: { shape: TokenShape; size?: number }) {
  const path = shapeSvgPath(shape);
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d={path} stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function TokenShapeDropdown({ value, onChange }: TokenShapeDropdownProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setSearch("");
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  // Focus search when opening
  useEffect(() => {
    if (open && searchRef.current) {
      searchRef.current.focus();
    }
  }, [open]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      setOpen(false);
      setSearch("");
    }
  }, []);

  const handleSelect = useCallback((shape: TokenShape) => {
    onChange(shape);
    setOpen(false);
    setSearch("");
  }, [onChange]);

  // Filter groups by search term
  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return SHAPE_GROUPS;
    return SHAPE_GROUPS
      .map(group => ({
        ...group,
        shapes: group.shapes.filter(s => {
          const entry = getShapeEntry(s);
          return entry.label.toLowerCase().includes(q) || s.includes(q);
        }),
      }))
      .filter(g => g.shapes.length > 0);
  }, [search]);

  const currentLabel = shapeLabel(value);

  return (
    <div ref={containerRef} className="relative" onKeyDown={handleKeyDown}>
      {/* Trigger button */}
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 rounded px-2 py-1 w-full transition-colors"
        style={{
          fontSize: 11,
          background: "rgba(255,255,255,0.06)",
          border: "1px solid rgba(255,255,255,0.12)",
          color: "rgba(255,255,255,0.85)",
        }}
      >
        <ShapeGlyph shape={value} size={14} />
        <span className="flex-1 text-left truncate">{currentLabel}</span>
        <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" style={{ opacity: 0.4 }}>
          <path d="M2 3.5l3 3 3-3" stroke="currentColor" strokeWidth="1.2" fill="none" />
        </svg>
      </button>

      {/* Dropdown panel */}
      {open && (
        <div
          className="absolute z-50 rounded shadow-lg"
          style={{
            top: "100%",
            left: 0,
            right: 0,
            marginTop: 4,
            background: "#1a1a2e",
            border: "1px solid rgba(255,255,255,0.12)",
            maxHeight: 320,
            overflowY: "auto",
            minWidth: 200,
          }}
        >
          {/* Search input */}
          <div className="sticky top-0 p-1.5" style={{ background: "#1a1a2e", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
            <input
              ref={searchRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search shapes..."
              className="rounded px-2 py-1 w-full"
              style={{
                fontSize: 10,
                background: "rgba(255,255,255,0.06)",
                border: "1px solid rgba(255,255,255,0.1)",
                color: "rgba(255,255,255,0.85)",
                outline: "none",
              }}
            />
          </div>

          {/* Grouped shape list */}
          <div className="p-1">
            {filteredGroups.map(group => (
              <div key={group.label} className="mb-1">
                <div
                  className="px-1.5 py-0.5"
                  style={{
                    fontSize: 9,
                    fontWeight: 600,
                    color: "rgba(255,255,255,0.35)",
                    textTransform: "uppercase",
                    letterSpacing: "0.05em",
                  }}
                >
                  {group.label}
                </div>
                <div className="flex flex-wrap gap-0.5">
                  {group.shapes.map(s => {
                    const isActive = s === value;
                    return (
                      <button
                        key={s}
                        onClick={() => handleSelect(s)}
                        className="flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors"
                        title={shapeLabel(s)}
                        style={{
                          fontSize: 9,
                          background: isActive ? "rgba(96,165,250,0.2)" : "rgba(255,255,255,0.03)",
                          color: isActive ? "#60a5fa" : "rgba(255,255,255,0.55)",
                          border: isActive ? "1px solid rgba(96,165,250,0.3)" : "1px solid transparent",
                        }}
                      >
                        <ShapeGlyph shape={s} size={12} />
                        <span>{shapeLabel(s)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            {filteredGroups.length === 0 && (
              <div className="px-2 py-2" style={{ fontSize: 10, color: "rgba(255,255,255,0.3)" }}>
                No shapes match "{search}"
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
