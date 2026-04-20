/**
 * MapMenu — Map generation panel with three tabs:
 *   1. Generate: biome, size, seed, topology, water, clutter, encounter style, notes
 *   2. Startup Maps: 20 immutable golden maps
 *   3. Semi-Custom: dropdowns + notes that build a MapSpec
 *
 * Sends GENERATE_MAP intent to server, or LOAD_MAP for startup maps.
 * Keyboard accessible, responsive layout.
 */

import { useState, useCallback, useMemo } from "react";
import { useMap3dStore } from "../store/map3dStore.js";
import type { McpClient } from "../lib/mcpClient.js";
import {
  type Biome,
  type Topology,
  type WaterPresence,
  type ClutterDensity,
  type EncounterStyle,
  BiomeSchema,
  TopologySchema,
  WaterPresenceSchema,
  ClutterDensitySchema,
  EncounterStyleSchema,
  BIOME_LABELS,
  MAP_SIZE_PRESETS,
  CHUNK_THRESHOLD_VOLUME,
} from "@dnd-map/shared";

// ---------------------------------------------------------------------------
// Startup map definitions (client-side list for the menu)
// ---------------------------------------------------------------------------

interface StartupMapEntry {
  id: string;
  name: string;
  biome: Biome;
  dims: string;
  spec: { w: number; h: number; d: number; seed: number; biome: string; topology: string; water: string; clutter: string; encounterStyle: string; notes: string };
}

const STARTUP_MAP_LIST: StartupMapEntry[] = [
  { id: "01-crescent-cove", name: "Crescent Cove", biome: "beach", dims: "120x120x8", spec: { w: 120, h: 120, d: 8, seed: 10101, biome: "beach", topology: "flat", water: "coast", clutter: "medium", encounterStyle: "mixed", notes: "" } },
  { id: "02-tide-pools", name: "Tide Pools", biome: "beach", dims: "100x140x6", spec: { w: 100, h: 140, d: 6, seed: 10102, biome: "beach", topology: "flat", water: "coast", clutter: "high", encounterStyle: "open", notes: "" } },
  { id: "03-glowshroom-hollows", name: "Glowshroom Hollows", biome: "cave", dims: "120x120x8", spec: { w: 120, h: 120, d: 8, seed: 20101, biome: "cave", topology: "flat", water: "lake", clutter: "high", encounterStyle: "mixed", notes: "" } },
  { id: "04-basalt-tunnels", name: "Basalt Tunnels", biome: "cave", dims: "140x100x8", spec: { w: 140, h: 100, d: 8, seed: 20102, biome: "cave", topology: "flat", water: "none", clutter: "medium", encounterStyle: "chokepoints", notes: "" } },
  { id: "05-crossroads-market", name: "Crossroads Market", biome: "village", dims: "140x140x6", spec: { w: 140, h: 140, d: 6, seed: 30101, biome: "village", topology: "flat", water: "none", clutter: "medium", encounterStyle: "open", notes: "plaza" } },
  { id: "06-riverside-hamlet", name: "Riverside Hamlet", biome: "village", dims: "160x120x6", spec: { w: 160, h: 120, d: 6, seed: 30102, biome: "village", topology: "flat", water: "river", clutter: "medium", encounterStyle: "mixed", notes: "bridge" } },
  { id: "07-knife-pass", name: "Knife Pass", biome: "mountain_pass", dims: "180x120x12", spec: { w: 180, h: 120, d: 12, seed: 40101, biome: "mountain_pass", topology: "cliffy", water: "none", clutter: "low", encounterStyle: "chokepoints", notes: "" } },
  { id: "08-snowline-switchback", name: "Snowline Switchback", biome: "mountain_pass", dims: "160x160x12", spec: { w: 160, h: 160, d: 12, seed: 40102, biome: "mountain_pass", topology: "rolling", water: "river", clutter: "medium", encounterStyle: "mixed", notes: "bridge" } },
  { id: "09-sunken-atrium", name: "Sunken Atrium", biome: "ruins", dims: "120x120x8", spec: { w: 120, h: 120, d: 8, seed: 50101, biome: "ruins", topology: "flat", water: "lake", clutter: "medium", encounterStyle: "chokepoints", notes: "altar" } },
  { id: "10-shattered-colonnade", name: "Shattered Colonnade", biome: "ruins", dims: "140x140x8", spec: { w: 140, h: 140, d: 8, seed: 50102, biome: "ruins", topology: "flat", water: "none", clutter: "high", encounterStyle: "chokepoints", notes: "" } },
  { id: "11-storm-deck", name: "Storm Deck", biome: "ship", dims: "120x80x6", spec: { w: 120, h: 80, d: 6, seed: 60101, biome: "ship", topology: "flat", water: "coast", clutter: "low", encounterStyle: "open", notes: "" } },
  { id: "12-galleon-hold", name: "Galleon Hold", biome: "ship", dims: "120x100x8", spec: { w: 120, h: 100, d: 8, seed: 60102, biome: "ship", topology: "flat", water: "coast", clutter: "low", encounterStyle: "mixed", notes: "" } },
  { id: "13-hunting-glade", name: "Hunting Glade", biome: "forest", dims: "160x160x8", spec: { w: 160, h: 160, d: 8, seed: 70101, biome: "forest", topology: "rolling", water: "river", clutter: "high", encounterStyle: "mixed", notes: "" } },
  { id: "14-blackwater-mire", name: "Blackwater Mire", biome: "swamp", dims: "160x160x8", spec: { w: 160, h: 160, d: 8, seed: 80101, biome: "swamp", topology: "flat", water: "lake", clutter: "high", encounterStyle: "mixed", notes: "" } },
  { id: "15-dune-ridge", name: "Dune Ridge", biome: "desert", dims: "160x160x6", spec: { w: 160, h: 160, d: 6, seed: 90101, biome: "desert", topology: "rolling", water: "lake", clutter: "low", encounterStyle: "open", notes: "" } },
  { id: "16-ice-shelf", name: "Ice Shelf", biome: "arctic", dims: "160x160x8", spec: { w: 160, h: 160, d: 8, seed: 100101, biome: "arctic", topology: "flat", water: "lake", clutter: "low", encounterStyle: "open", notes: "" } },
  { id: "17-ash-basin", name: "Ash Basin", biome: "volcano", dims: "140x140x10", spec: { w: 140, h: 140, d: 10, seed: 110101, biome: "volcano", topology: "rolling", water: "none", clutter: "low", encounterStyle: "mixed", notes: "" } },
  { id: "18-alley-grid", name: "Alley Grid", biome: "city_streets", dims: "180x180x6", spec: { w: 180, h: 180, d: 6, seed: 120101, biome: "city_streets", topology: "flat", water: "none", clutter: "medium", encounterStyle: "mixed", notes: "plaza" } },
  { id: "19-smugglers-mouth", name: "Smuggler's Mouth", biome: "coast_cave", dims: "160x140x10", spec: { w: 160, h: 140, d: 10, seed: 130101, biome: "coast_cave", topology: "cliffy", water: "coast", clutter: "medium", encounterStyle: "mixed", notes: "cave_entrance" } },
  { id: "20-chokepoint-ring", name: "Chokepoint Ring", biome: "mixed_arena", dims: "200x200x6", spec: { w: 200, h: 200, d: 6, seed: 140101, biome: "mixed_arena", topology: "flat", water: "none", clutter: "low", encounterStyle: "chokepoints", notes: "" } },
];

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const label: React.CSSProperties = {
  fontSize: 10,
  fontWeight: 600,
  textTransform: "uppercase",
  letterSpacing: "0.05em",
  color: "rgba(255,255,255,0.4)",
  marginBottom: 2,
};

const select: React.CSSProperties = {
  width: "100%",
  fontSize: 11,
  padding: "4px 6px",
  borderRadius: 4,
  border: "1px solid rgba(255,255,255,0.1)",
  background: "rgba(255,255,255,0.06)",
  color: "rgba(255,255,255,0.85)",
  outline: "none",
};

const input: React.CSSProperties = {
  ...select,
};

const tabBtn = (active: boolean): React.CSSProperties => ({
  flex: 1,
  fontSize: 10,
  fontWeight: active ? 700 : 500,
  padding: "4px 0",
  border: "none",
  borderBottom: active ? "2px solid #60a5fa" : "2px solid transparent",
  background: "transparent",
  color: active ? "#93c5fd" : "rgba(255,255,255,0.45)",
  cursor: "pointer",
  transition: "all 0.15s",
});

const generateBtn: React.CSSProperties = {
  width: "100%",
  fontSize: 12,
  fontWeight: 600,
  padding: "6px 0",
  borderRadius: 4,
  border: "1px solid rgba(96,165,250,0.3)",
  background: "rgba(96,165,250,0.15)",
  color: "#93c5fd",
  cursor: "pointer",
  transition: "all 0.15s",
};

const startupBtn: React.CSSProperties = {
  width: "100%",
  fontSize: 11,
  padding: "5px 8px",
  borderRadius: 4,
  border: "1px solid rgba(255,255,255,0.08)",
  background: "rgba(255,255,255,0.04)",
  color: "rgba(255,255,255,0.75)",
  cursor: "pointer",
  textAlign: "left" as const,
  transition: "all 0.15s",
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

type Tab = "generate" | "startup" | "semicustom";

export function MapMenu({ mcpClient }: { mcpClient: McpClient | null }) {
  const showToast = useMap3dStore((s) => s.showToast);
  const [tab, setTab] = useState<Tab>("generate");
  const [generating, setGenerating] = useState(false);

  // Generate tab state
  const [biome, setBiome] = useState<Biome>("forest");
  const [sizePreset, setSizePreset] = useState(0); // index into MAP_SIZE_PRESETS
  const [advancedSize, setAdvancedSize] = useState(false);
  const [customW, setCustomW] = useState(80);
  const [customH, setCustomH] = useState(80);
  const [customD, setCustomD] = useState(4);
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 0x7fffffff));
  const [topology, setTopology] = useState<Topology>("flat");
  const [water, setWater] = useState<WaterPresence>("none");
  const [clutter, setClutter] = useState<ClutterDensity>("medium");
  const [encounterStyle, setEncounterStyle] = useState<EncounterStyle>("mixed");
  const [notes, setNotes] = useState("");

  const dims = useMemo(() => {
    if (advancedSize) return { w: customW, h: customH, d: customD };
    const preset = MAP_SIZE_PRESETS[sizePreset];
    return preset ? { w: preset.w, h: preset.h, d: preset.d } : { w: 80, h: 80, d: 4 };
  }, [advancedSize, customW, customH, customD, sizePreset]);

  const volume = dims.w * dims.h * dims.d;
  const isHuge = volume > CHUNK_THRESHOLD_VOLUME;
  const memEstimateMB = ((volume * 2) / (1024 * 1024)).toFixed(1);

  const randomizeSeed = useCallback(() => {
    setSeed(Math.floor(Math.random() * 0x7fffffff));
  }, []);

  const copySeed = useCallback(() => {
    navigator.clipboard.writeText(String(seed));
    showToast("info", `Seed ${seed} copied`);
  }, [seed, showToast]);

  // -------------------------------------------------------------------------
  // Generate handler
  // -------------------------------------------------------------------------

  const handleGenerate = useCallback(() => {
    if (!mcpClient) {
      showToast("error", "Not connected to server");
      return;
    }

    if (isHuge) {
      const confirmed = window.confirm(
        `This map is ${dims.w}x${dims.h}x${dims.d} (${memEstimateMB} MB). ` +
        `Generation may take several seconds. Continue?`
      );
      if (!confirmed) return;
    }

    setGenerating(true);
    const spec = {
      w: dims.w,
      h: dims.h,
      d: dims.d,
      seed,
      biome,
      topology,
      water,
      clutter,
      encounterStyle,
      notes,
    };

    const { promise } = mcpClient.sendIntent("GENERATE_MAP", { spec });
    promise
      .then((ack) => {
        if (ack.accepted) {
          showToast("info", `Map generated: ${biome} ${dims.w}x${dims.h}x${dims.d} seed=${seed}`);
        } else {
          showToast("error", `Generation rejected: ${ack.reason ?? "unknown"}`);
        }
      })
      .catch((err: Error) => showToast("error", err.message))
      .finally(() => setGenerating(false));
  }, [mcpClient, dims, seed, biome, topology, water, clutter, encounterStyle, notes, isHuge, memEstimateMB, showToast]);

  // -------------------------------------------------------------------------
  // Startup map load handler
  // -------------------------------------------------------------------------

  const handleLoadStartup = useCallback(
    async (mapId: string) => {
      if (!mcpClient) {
        showToast("error", "Not connected to server");
        return;
      }

      const entry = STARTUP_MAP_LIST.find((m) => m.id === mapId);
      if (!entry) {
        showToast("error", `Unknown startup map: ${mapId}`);
        return;
      }

      const spec = entry.spec;

      setGenerating(true);
      const { promise } = mcpClient.sendIntent("GENERATE_MAP", { spec });
      promise
        .then((ack) => {
          if (ack.accepted) {
            showToast("info", `Loaded: ${entry.name}`);
          } else {
            showToast("error", `Load rejected: ${ack.reason ?? "unknown"}`);
          }
        })
        .catch((err: Error) => showToast("error", err.message))
        .finally(() => setGenerating(false));
    },
    [mcpClient, showToast]
  );

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  return (
    <div className="flex flex-col gap-1 p-3" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
      <div style={{ ...label, marginBottom: 4 }}>Map Menu</div>

      {/* Tabs */}
      <div className="flex" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
        <button style={tabBtn(tab === "generate")} onClick={() => setTab("generate")}>Generate</button>
        <button style={tabBtn(tab === "startup")} onClick={() => setTab("startup")}>Startup</button>
        <button style={tabBtn(tab === "semicustom")} onClick={() => setTab("semicustom")}>Custom</button>
      </div>

      {/* Tab content */}
      <div className="flex flex-col gap-2 mt-1" style={{ maxHeight: 400, overflowY: "auto" }}>
        {tab === "generate" && (
          <GenerateTab
            biome={biome} setBiome={setBiome}
            sizePreset={sizePreset} setSizePreset={setSizePreset}
            advancedSize={advancedSize} setAdvancedSize={setAdvancedSize}
            customW={customW} setCustomW={setCustomW}
            customH={customH} setCustomH={setCustomH}
            customD={customD} setCustomD={setCustomD}
            seed={seed} setSeed={setSeed}
            randomizeSeed={randomizeSeed} copySeed={copySeed}
            topology={topology} setTopology={setTopology}
            water={water} setWater={setWater}
            clutter={clutter} setClutter={setClutter}
            encounterStyle={encounterStyle} setEncounterStyle={setEncounterStyle}
            notes={notes} setNotes={setNotes}
            dims={dims} isHuge={isHuge} memEstimateMB={memEstimateMB}
            generating={generating} onGenerate={handleGenerate}
          />
        )}

        {tab === "startup" && (
          <StartupTab generating={generating} onLoad={handleLoadStartup} />
        )}

        {tab === "semicustom" && (
          <SemiCustomTab
            biome={biome} setBiome={setBiome}
            topology={topology} setTopology={setTopology}
            water={water} setWater={setWater}
            clutter={clutter} setClutter={setClutter}
            encounterStyle={encounterStyle} setEncounterStyle={setEncounterStyle}
            notes={notes} setNotes={setNotes}
            generating={generating} onGenerate={handleGenerate}
          />
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Generate Tab
// ---------------------------------------------------------------------------

function GenerateTab({
  biome, setBiome,
  sizePreset, setSizePreset,
  advancedSize, setAdvancedSize,
  customW, setCustomW,
  customH, setCustomH,
  customD, setCustomD,
  seed, setSeed,
  randomizeSeed, copySeed,
  topology, setTopology,
  water, setWater,
  clutter, setClutter,
  encounterStyle, setEncounterStyle,
  notes, setNotes,
  dims, isHuge, memEstimateMB,
  generating, onGenerate,
}: {
  biome: Biome; setBiome: (b: Biome) => void;
  sizePreset: number; setSizePreset: (i: number) => void;
  advancedSize: boolean; setAdvancedSize: (v: boolean) => void;
  customW: number; setCustomW: (v: number) => void;
  customH: number; setCustomH: (v: number) => void;
  customD: number; setCustomD: (v: number) => void;
  seed: number; setSeed: (s: number) => void;
  randomizeSeed: () => void; copySeed: () => void;
  topology: Topology; setTopology: (t: Topology) => void;
  water: WaterPresence; setWater: (w: WaterPresence) => void;
  clutter: ClutterDensity; setClutter: (c: ClutterDensity) => void;
  encounterStyle: EncounterStyle; setEncounterStyle: (e: EncounterStyle) => void;
  notes: string; setNotes: (n: string) => void;
  dims: { w: number; h: number; d: number }; isHuge: boolean; memEstimateMB: string;
  generating: boolean; onGenerate: () => void;
}) {
  const biomes = BiomeSchema.options;

  return (
    <>
      {/* Biome */}
      <div>
        <div style={label}>Biome</div>
        <select style={select} value={biome} onChange={(e) => setBiome(e.target.value as Biome)}>
          {biomes.map((b) => (
            <option key={b} value={b}>{BIOME_LABELS[b]}</option>
          ))}
        </select>
      </div>

      {/* Size */}
      <div>
        <div className="flex items-center justify-between">
          <div style={label}>Size</div>
          <button
            onClick={() => setAdvancedSize(!advancedSize)}
            style={{ fontSize: 9, color: "rgba(255,255,255,0.35)", background: "none", border: "none", cursor: "pointer" }}
          >
            {advancedSize ? "Presets" : "Custom"}
          </button>
        </div>
        {!advancedSize ? (
          <select
            style={select}
            value={sizePreset}
            onChange={(e) => setSizePreset(Number(e.target.value))}
          >
            {MAP_SIZE_PRESETS.map((p, i) => (
              <option key={i} value={i}>{p.label}</option>
            ))}
          </select>
        ) : (
          <div className="flex gap-1">
            <input type="number" style={{ ...input, width: "33%" }} min={10} max={500} value={customW} onChange={(e) => setCustomW(Number(e.target.value))} placeholder="W" />
            <input type="number" style={{ ...input, width: "33%" }} min={10} max={500} value={customH} onChange={(e) => setCustomH(Number(e.target.value))} placeholder="H" />
            <input type="number" style={{ ...input, width: "33%" }} min={1} max={500} value={customD} onChange={(e) => setCustomD(Number(e.target.value))} placeholder="D" />
          </div>
        )}
      </div>

      {/* Seed */}
      <div>
        <div style={label}>Seed</div>
        <div className="flex gap-1">
          <input
            type="number"
            style={{ ...input, flex: 1 }}
            value={seed}
            onChange={(e) => setSeed(Number(e.target.value))}
          />
          <button
            onClick={randomizeSeed}
            style={{ ...select, width: "auto", padding: "2px 6px", cursor: "pointer" }}
            title="Randomize seed"
          >
            Rand
          </button>
          <button
            onClick={copySeed}
            style={{ ...select, width: "auto", padding: "2px 6px", cursor: "pointer" }}
            title="Copy seed to clipboard"
          >
            Copy
          </button>
        </div>
      </div>

      {/* Topology */}
      <div>
        <div style={label}>Topology</div>
        <select style={select} value={topology} onChange={(e) => setTopology(e.target.value as Topology)}>
          {TopologySchema.options.map((t) => (
            <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>
          ))}
        </select>
      </div>

      {/* Water */}
      <div>
        <div style={label}>Water</div>
        <select style={select} value={water} onChange={(e) => setWater(e.target.value as WaterPresence)}>
          {WaterPresenceSchema.options.map((w) => (
            <option key={w} value={w}>{w[0].toUpperCase() + w.slice(1)}</option>
          ))}
        </select>
      </div>

      {/* Clutter */}
      <div>
        <div style={label}>Clutter</div>
        <select style={select} value={clutter} onChange={(e) => setClutter(e.target.value as ClutterDensity)}>
          {ClutterDensitySchema.options.map((c) => (
            <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>
          ))}
        </select>
      </div>

      {/* Encounter Style */}
      <div>
        <div style={label}>Encounter Style</div>
        <select style={select} value={encounterStyle} onChange={(e) => setEncounterStyle(e.target.value as EncounterStyle)}>
          {EncounterStyleSchema.options.map((es) => (
            <option key={es} value={es}>{es[0].toUpperCase() + es.slice(1)}</option>
          ))}
        </select>
      </div>

      {/* Notes */}
      <div>
        <div style={label}>Notes (keywords: bridge, plaza, altar, ruins, shipwreck)</div>
        <input
          type="text"
          style={input}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional keywords..."
          maxLength={200}
        />
      </div>

      {/* Huge map warning */}
      {isHuge && (
        <div style={{
          fontSize: 10,
          color: "#fbbf24",
          background: "rgba(251,191,36,0.08)",
          padding: "4px 6px",
          borderRadius: 4,
          border: "1px solid rgba(251,191,36,0.2)",
        }}>
          Large map: {dims.w}x{dims.h}x{dims.d} (~{memEstimateMB} MB). May take several seconds.
        </div>
      )}

      {/* Generate button */}
      <button
        style={{
          ...generateBtn,
          opacity: generating ? 0.5 : 1,
          cursor: generating ? "wait" : "pointer",
        }}
        onClick={onGenerate}
        disabled={generating}
      >
        {generating ? "Generating..." : "Generate Map"}
      </button>
    </>
  );
}

// ---------------------------------------------------------------------------
// Startup Maps Tab
// ---------------------------------------------------------------------------

function StartupTab({ generating, onLoad }: { generating: boolean; onLoad: (id: string) => void }) {
  const [filter, setFilter] = useState("");

  const filtered = useMemo(() => {
    if (!filter) return STARTUP_MAP_LIST;
    const lower = filter.toLowerCase();
    return STARTUP_MAP_LIST.filter(
      (m) => m.name.toLowerCase().includes(lower) || m.biome.toLowerCase().includes(lower)
    );
  }, [filter]);

  return (
    <>
      <input
        type="text"
        style={input}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder="Filter maps..."
      />
      <div className="flex flex-col gap-1" style={{ maxHeight: 320, overflowY: "auto" }}>
        {filtered.map((m) => (
          <button
            key={m.id}
            style={startupBtn}
            onClick={() => onLoad(m.id)}
            disabled={generating}
            title={`${m.name} (${BIOME_LABELS[m.biome]}) ${m.dims}`}
          >
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <img
                src={`/startup-maps/${m.id}.png`}
                alt={m.name}
                style={{ width: 36, height: 36, borderRadius: 3, objectFit: "cover", flexShrink: 0, background: "rgba(0,0,0,0.3)" }}
                loading="lazy"
              />
              <div>
                <div style={{ fontSize: 11, fontWeight: 600, color: "rgba(255,255,255,0.85)" }}>{m.name}</div>
                <div style={{ fontSize: 9, color: "rgba(255,255,255,0.35)", marginTop: 1 }}>
                  {BIOME_LABELS[m.biome]} &middot; {m.dims}
                </div>
              </div>
            </div>
          </button>
        ))}
        {filtered.length === 0 && (
          <div style={{ fontSize: 10, color: "rgba(255,255,255,0.3)", textAlign: "center", padding: 8 }}>
            No maps match filter
          </div>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Semi-Custom Tab
// ---------------------------------------------------------------------------

function SemiCustomTab({
  biome, setBiome,
  topology, setTopology,
  water, setWater,
  clutter, setClutter,
  encounterStyle, setEncounterStyle,
  notes, setNotes,
  generating, onGenerate,
}: {
  biome: Biome; setBiome: (b: Biome) => void;
  topology: Topology; setTopology: (t: Topology) => void;
  water: WaterPresence; setWater: (w: WaterPresence) => void;
  clutter: ClutterDensity; setClutter: (c: ClutterDensity) => void;
  encounterStyle: EncounterStyle; setEncounterStyle: (e: EncounterStyle) => void;
  notes: string; setNotes: (n: string) => void;
  generating: boolean; onGenerate: () => void;
}) {
  const biomes = BiomeSchema.options;

  return (
    <>
      <div style={{ fontSize: 10, color: "rgba(255,255,255,0.35)", marginBottom: 4 }}>
        Quick customization. Uses current size and seed from Generate tab.
      </div>

      <div>
        <div style={label}>Biome</div>
        <select style={select} value={biome} onChange={(e) => setBiome(e.target.value as Biome)}>
          {biomes.map((b) => (
            <option key={b} value={b}>{BIOME_LABELS[b]}</option>
          ))}
        </select>
      </div>

      <div>
        <div style={label}>Topology</div>
        <select style={select} value={topology} onChange={(e) => setTopology(e.target.value as Topology)}>
          {TopologySchema.options.map((t) => (
            <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>
          ))}
        </select>
      </div>

      <div>
        <div style={label}>Water</div>
        <select style={select} value={water} onChange={(e) => setWater(e.target.value as WaterPresence)}>
          {WaterPresenceSchema.options.map((w) => (
            <option key={w} value={w}>{w[0].toUpperCase() + w.slice(1)}</option>
          ))}
        </select>
      </div>

      <div>
        <div style={label}>Clutter</div>
        <select style={select} value={clutter} onChange={(e) => setClutter(e.target.value as ClutterDensity)}>
          {ClutterDensitySchema.options.map((c) => (
            <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>
          ))}
        </select>
      </div>

      <div>
        <div style={label}>Encounter Style</div>
        <select style={select} value={encounterStyle} onChange={(e) => setEncounterStyle(e.target.value as EncounterStyle)}>
          {EncounterStyleSchema.options.map((es) => (
            <option key={es} value={es}>{es[0].toUpperCase() + es.slice(1)}</option>
          ))}
        </select>
      </div>

      <div>
        <div style={label}>Notes</div>
        <input
          type="text"
          style={input}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="bridge, plaza, altar, ruins, shipwreck..."
          maxLength={200}
        />
      </div>

      <button
        style={{
          ...generateBtn,
          opacity: generating ? 0.5 : 1,
          cursor: generating ? "wait" : "pointer",
        }}
        onClick={onGenerate}
        disabled={generating}
      >
        {generating ? "Generating..." : "Generate Custom Map"}
      </button>
    </>
  );
}
