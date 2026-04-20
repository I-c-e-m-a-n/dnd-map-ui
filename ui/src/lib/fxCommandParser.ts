/**
 * FX Command Parser — Converts /fx text commands into CREATE_EFFECT intent payloads.
 *
 * Supported commands:
 *   /fx sphere <palette> radius <r> at <x y z> [ttl <ms>]
 *   /fx ring <palette> radius <r> at <x y z> [ttl <ms>]
 *   /fx cone <palette> length <l> angle <a> from <x y z> toward <x y z> [ttl <ms>]
 *   /fx line <palette> from <x y z> to <x y z> [ttl <ms>]
 *   /fx box <palette> at <x y z> size <w h> [ttl <ms>]
 *   /fx impact <palette> at <x y z> [ttl <ms>]
 *   /fx teleport <palette> at <x y z> [ttl <ms>]
 *   /fx melee <palette> at <x y z> toward <x y z> [ttl <ms>]
 *   /fx point <palette> at <x y z> [ttl <ms>]
 *   /fx cylinder <palette> radius <r> height <h> at <x y z> [ttl <ms>]
 *   /fx delete <id>
 *   /fx clear
 *
 * Also handles:
 *   /measure from <x y z> to <x y z>   — returns distance (client-only)
 *   /z <level>                          — sets z-slice (client-only)
 *   /focus <tokenId>                    — selects and centers on token (client-only)
 *
 * Returns null if the command is not recognized as an FX/QoL command.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface FxCreateIntent {
  type: "create_effect";
  payload: {
    kind: string;
    anchor: { type: "world"; pos: { x: number; y: number; z: number } };
    shape: Record<string, unknown>;
    style: { palette: string; intensity: number; opacity: number };
    ttlMs: number;
  };
}

export interface FxDeleteIntent {
  type: "delete_effect";
  payload: { id: string };
}

export interface FxClearIntent {
  type: "clear_effects";
}

export interface MeasureResult {
  type: "measure";
  from: { x: number; y: number; z: number };
  to: { x: number; y: number; z: number };
  distance: number;
}

export interface SetZResult {
  type: "set_z";
  z: number;
}

export interface FocusResult {
  type: "focus";
  tokenId: string;
}

export interface TerrainPaintIntent {
  type: "terrain_paint";
  terrainType: number;
  cells: { x: number; y: number }[];
}

export interface TerrainCarpetIntent {
  type: "terrain_carpet";
  terrainType: number;
  from: { x: number; y: number; z: number };
  to: { x: number; y: number; z: number };
  all: boolean;
}

export interface FogPaintIntent {
  type: "fog_paint";
  visibility: "reveal" | "hide";
  cells: { x: number; y: number }[];
}

export interface FogCarpetIntent {
  type: "fog_carpet";
  visibility: "reveal" | "cover";
  from: { x: number; y: number; z: number };
  to: { x: number; y: number; z: number };
  all: boolean;
}

export interface ResizeMapIntent {
  type: "resize_map";
  w: number;
  h: number;
  d: number;
}

export interface PingIntent {
  type: "ping";
  cell: { x: number; y: number; z: number };
  style: "default" | "danger" | "info";
}

export interface ObstacleAddIntent {
  type: "obstacle_add";
  pos: { x: number; y: number; z: number };
  size: { w: number; h: number; d: number };
  kind: string;
}

export interface ObstacleDeleteIntent {
  type: "obstacle_delete";
  id: string;
}

export interface HelpResult {
  type: "help";
}

export type ParsedCommand =
  | FxCreateIntent
  | FxDeleteIntent
  | FxClearIntent
  | MeasureResult
  | SetZResult
  | FocusResult
  | TerrainPaintIntent
  | TerrainCarpetIntent
  | FogPaintIntent
  | FogCarpetIntent
  | PingIntent
  | ObstacleAddIntent
  | ObstacleDeleteIntent
  | ResizeMapIntent
  | HelpResult
  | null;

// ---------------------------------------------------------------------------
// Palette aliases
// ---------------------------------------------------------------------------

const PALETTE_ALIASES: Record<string, string> = {
  fire: "fire",
  flame: "fire",
  ice: "ice",
  frost: "ice",
  cold: "ice",
  arcane: "arcane",
  magic: "arcane",
  necrotic: "necrotic",
  poison: "poison",
  acid: "poison",
  holy: "holy",
  radiant: "holy",
  divine: "holy",
  lightning: "lightning",
  thunder: "lightning",
  electric: "lightning",
  force: "force",
  psychic: "psychic",
  shadow: "shadow",
  dark: "shadow",
  neutral: "neutral",
  white: "neutral",
};

function resolvePalette(s: string): string {
  return PALETTE_ALIASES[s.toLowerCase()] ?? s.toLowerCase();
}

// ---------------------------------------------------------------------------
// Token parsing helpers
// ---------------------------------------------------------------------------

function parseVec3(tokens: string[], startIdx: number): { pos: { x: number; y: number; z: number }; consumed: number } | null {
  if (startIdx + 2 >= tokens.length) return null;
  const x = parseInt(tokens[startIdx], 10);
  const y = parseInt(tokens[startIdx + 1], 10);
  const z = parseInt(tokens[startIdx + 2], 10);
  if (isNaN(x) || isNaN(y) || isNaN(z)) return null;
  return { pos: { x, y, z }, consumed: 3 };
}

function findKeyword(tokens: string[], keyword: string): number {
  return tokens.findIndex((t) => t.toLowerCase() === keyword);
}

function parseNumberAfter(tokens: string[], keyword: string): number | null {
  const idx = findKeyword(tokens, keyword);
  if (idx < 0 || idx + 1 >= tokens.length) return null;
  const n = parseFloat(tokens[idx + 1]);
  return isNaN(n) ? null : n;
}

function parseTtl(tokens: string[]): number {
  const idx = findKeyword(tokens, "ttl");
  if (idx < 0 || idx + 1 >= tokens.length) return 3000;
  const raw = tokens[idx + 1];
  // Support "10s" (seconds) and "5000" (raw milliseconds)
  const hasSuffix = raw.toLowerCase().endsWith("s");
  const num = parseFloat(raw);
  if (isNaN(num) || num <= 0) return 3000;
  return hasSuffix ? num * 1000 : num;
}

// ---------------------------------------------------------------------------
// Main parser
// ---------------------------------------------------------------------------

export function parseFxCommand(input: string): ParsedCommand {
  const trimmed = input.trim();
  if (!trimmed.startsWith("/")) return null;

  const parts = trimmed.split(/\s+/);
  const cmd = parts[0].toLowerCase();

  // -----------------------------------------------------------------------
  // /z <level>
  // -----------------------------------------------------------------------
  if (cmd === "/z" && parts.length >= 2) {
    const z = parseInt(parts[1], 10);
    if (!isNaN(z)) return { type: "set_z", z };
  }

  // -----------------------------------------------------------------------
  // /focus <tokenId>
  // -----------------------------------------------------------------------
  if (cmd === "/focus" && parts.length >= 2) {
    return { type: "focus", tokenId: parts[1] };
  }

  // -----------------------------------------------------------------------
  // /measure from <x y z> to <x y z>
  // -----------------------------------------------------------------------
  if (cmd === "/measure") {
    const fromIdx = findKeyword(parts, "from");
    const toIdx = findKeyword(parts, "to");
    if (fromIdx >= 0 && toIdx >= 0) {
      const fromVec = parseVec3(parts, fromIdx + 1);
      const toVec = parseVec3(parts, toIdx + 1);
      if (fromVec && toVec) {
        const dx = toVec.pos.x - fromVec.pos.x;
        const dy = toVec.pos.y - fromVec.pos.y;
        const dz = toVec.pos.z - fromVec.pos.z;
        const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
        return { type: "measure", from: fromVec.pos, to: toVec.pos, distance: Math.round(distance * 100) / 100 };
      }
    }
  }

  // -----------------------------------------------------------------------
  // /help
  // -----------------------------------------------------------------------
  if (cmd === "/help") {
    return { type: "help" };
  }

  // -----------------------------------------------------------------------
  // /terrain carpet <type> x1 y1 z1 x2 y2 z2  OR  /terrain carpet <type> all
  // /terrain <type> at <x> <y>  OR  /terrain <type> <x> <y>
  // -----------------------------------------------------------------------
  if (cmd === "/terrain") {
    if (parts.length < 2) return null;

    // /terrain carpet <type> ...
    if (parts[1].toLowerCase() === "carpet") {
      if (parts.length < 3) return null;
      const terrainType = parseInt(parts[2], 10);
      if (isNaN(terrainType) || terrainType < 0 || terrainType > 15) return null;

      if (parts.length >= 4 && parts[3].toLowerCase() === "all") {
        return { type: "terrain_carpet", terrainType, from: { x: 0, y: 0, z: 0 }, to: { x: 0, y: 0, z: 0 }, all: true };
      }

      if (parts.length >= 9) {
        const x1 = parseInt(parts[3], 10), y1 = parseInt(parts[4], 10), z1 = parseInt(parts[5], 10);
        const x2 = parseInt(parts[6], 10), y2 = parseInt(parts[7], 10), z2 = parseInt(parts[8], 10);
        if ([x1, y1, z1, x2, y2, z2].some(isNaN)) return null;
        return {
          type: "terrain_carpet", terrainType,
          from: { x: Math.min(x1, x2), y: Math.min(y1, y2), z: Math.min(z1, z2) },
          to: { x: Math.max(x1, x2), y: Math.max(y1, y2), z: Math.max(z1, z2) },
          all: false,
        };
      }
      return null;
    }

    // /terrain <type> <x> <y> ...
    const terrainType = parseInt(parts[1], 10);
    if (isNaN(terrainType) || terrainType < 0 || terrainType > 15) return null;
    const cells: { x: number; y: number }[] = [];
    let i = 2;
    while (i < parts.length) {
      if (parts[i].toLowerCase() === "at") { i++; continue; }
      const x = parseInt(parts[i], 10);
      const y = parseInt(parts[i + 1], 10);
      if (!isNaN(x) && !isNaN(y)) {
        cells.push({ x, y });
        i += 2;
      } else {
        i++;
      }
    }
    if (cells.length === 0) return null;
    return { type: "terrain_paint", terrainType, cells };
  }

  // -----------------------------------------------------------------------
  // /fog cover|reveal x1 y1 z1 x2 y2 z2  OR  /fog cover|reveal all
  // /fog reveal|hide at <x> <y>  OR  /fog reveal|hide <x> <y>
  // -----------------------------------------------------------------------
  if (cmd === "/fog") {
    if (parts.length < 2) return null;
    const mode = parts[1].toLowerCase();

    // /fog cover ... | /fog reveal ...
    if (mode === "cover" || mode === "reveal") {
      // /fog cover|reveal all
      if (parts.length >= 3 && parts[2].toLowerCase() === "all") {
        return { type: "fog_carpet", visibility: mode as "reveal" | "cover", from: { x: 0, y: 0, z: 0 }, to: { x: 0, y: 0, z: 0 }, all: true };
      }

      // /fog cover|reveal x1 y1 z1 x2 y2 z2
      if (parts.length >= 8) {
        const x1 = parseInt(parts[2], 10), y1 = parseInt(parts[3], 10), z1 = parseInt(parts[4], 10);
        const x2 = parseInt(parts[5], 10), y2 = parseInt(parts[6], 10), z2 = parseInt(parts[7], 10);
        if ([x1, y1, z1, x2, y2, z2].some(isNaN)) return null;
        return {
          type: "fog_carpet", visibility: mode as "reveal" | "cover",
          from: { x: Math.min(x1, x2), y: Math.min(y1, y2), z: Math.min(z1, z2) },
          to: { x: Math.max(x1, x2), y: Math.max(y1, y2), z: Math.max(z1, z2) },
          all: false,
        };
      }

      // /fog reveal <x> <y> (single cells, backward compat with 'reveal')
      if (mode === "reveal") {
        const cells: { x: number; y: number }[] = [];
        let i = 2;
        while (i < parts.length) {
          if (parts[i].toLowerCase() === "at") { i++; continue; }
          const x = parseInt(parts[i], 10);
          const y = parseInt(parts[i + 1], 10);
          if (!isNaN(x) && !isNaN(y)) {
            cells.push({ x, y });
            i += 2;
          } else {
            i++;
          }
        }
        if (cells.length > 0) {
          return { type: "fog_paint", visibility: "reveal", cells };
        }
      }

      return null;
    }

    // /fog hide <x> <y> (backward compat)
    if (mode === "hide") {
      const cells: { x: number; y: number }[] = [];
      let i = 2;
      while (i < parts.length) {
        if (parts[i].toLowerCase() === "at") { i++; continue; }
        const x = parseInt(parts[i], 10);
        const y = parseInt(parts[i + 1], 10);
        if (!isNaN(x) && !isNaN(y)) {
          cells.push({ x, y });
          i += 2;
        } else {
          i++;
        }
      }
      if (cells.length === 0) return null;
      return { type: "fog_paint", visibility: "hide", cells };
    }

    return null;
  }

  // -----------------------------------------------------------------------
  // /ping <x> <y> [z] [style]
  // -----------------------------------------------------------------------
  if (cmd === "/ping") {
    if (parts.length < 3) return null;
    const x = parseInt(parts[1], 10);
    const y = parseInt(parts[2], 10);
    if (isNaN(x) || isNaN(y)) return null;
    const z = parts.length > 3 && !isNaN(parseInt(parts[3], 10)) ? parseInt(parts[3], 10) : 0;
    let style: "default" | "danger" | "info" = "default";
    const lastPart = parts[parts.length - 1].toLowerCase();
    if (lastPart === "danger" || lastPart === "info") style = lastPart;
    return { type: "ping", cell: { x, y, z }, style };
  }

  // -----------------------------------------------------------------------
  // /obstacle add <x> <y> [z] [w h d] [kind]
  // /obstacle delete <id>
  // -----------------------------------------------------------------------
  if (cmd === "/obstacle") {
    if (parts.length < 2) return null;
    const sub = parts[1].toLowerCase();
    if (sub === "delete" && parts.length >= 3) {
      return { type: "obstacle_delete", id: parts[2] };
    }
    if (sub === "add" && parts.length >= 4) {
      const x = parseInt(parts[2], 10);
      const y = parseInt(parts[3], 10);
      if (isNaN(x) || isNaN(y)) return null;
      const z = parts.length > 4 && !isNaN(parseInt(parts[4], 10)) ? parseInt(parts[4], 10) : 0;
      let w = 1, h = 1, d = 1;
      const sizeIdx = findKeyword(parts, "size");
      if (sizeIdx >= 0 && sizeIdx + 3 < parts.length) {
        w = parseInt(parts[sizeIdx + 1], 10) || 1;
        h = parseInt(parts[sizeIdx + 2], 10) || 1;
        d = parseInt(parts[sizeIdx + 3], 10) || 1;
      }
      const kindIdx = findKeyword(parts, "kind");
      const kind = kindIdx >= 0 && kindIdx + 1 < parts.length ? parts[kindIdx + 1] : "wall";
      return { type: "obstacle_add", pos: { x, y, z }, size: { w, h, d }, kind };
    }
    return null;
  }

  // -----------------------------------------------------------------------
  // /resize w h [d]
  // -----------------------------------------------------------------------
  if (cmd === "/resize") {
    if (parts.length < 3) return null;
    const w = parseInt(parts[1], 10);
    const h = parseInt(parts[2], 10);
    if (isNaN(w) || isNaN(h) || w < 1 || h < 1) return null;
    const d = parts.length >= 4 ? parseInt(parts[3], 10) : 1;
    if (isNaN(d) || d < 1) return null;
    return { type: "resize_map", w, h, d };
  }

  // -----------------------------------------------------------------------
  // /fx <subcommand> ...
  // -----------------------------------------------------------------------
  if (cmd !== "/fx") return null;
  if (parts.length < 2) return null;

  const sub = parts[1].toLowerCase();

  // /fx delete <id>
  if (sub === "delete" && parts.length >= 3) {
    return { type: "delete_effect", payload: { id: parts[2] } };
  }

  // /fx clear
  if (sub === "clear") {
    return { type: "clear_effects" };
  }

  // All other /fx commands follow: /fx <shape> <palette> ... at <x y z> [ttl <ms>]
  const shape = sub;
  const palette = parts.length >= 3 ? resolvePalette(parts[2]) : "neutral";
  const ttlMs = parseTtl(parts);

  // Find "at" position
  const atIdx = findKeyword(parts, "at");
  let anchorPos = { x: 0, y: 0, z: 0 };
  if (atIdx >= 0) {
    const v = parseVec3(parts, atIdx + 1);
    if (v) anchorPos = v.pos;
  }

  const baseStyle = { palette, intensity: 0.8, opacity: 0.6 };

  switch (shape) {
    case "sphere": {
      const radius = parseNumberAfter(parts, "radius") ?? 3;
      return {
        type: "create_effect",
        payload: {
          kind: "spell_sphere",
          anchor: { type: "world", pos: anchorPos },
          shape: { type: "sphere", radiusCells: radius },
          style: baseStyle,
          ttlMs,
        },
      };
    }

    case "ring": {
      const radius = parseNumberAfter(parts, "radius") ?? 3;
      return {
        type: "create_effect",
        payload: {
          kind: "spell_ring",
          anchor: { type: "world", pos: anchorPos },
          shape: { type: "ring", radiusCells: radius },
          style: baseStyle,
          ttlMs,
        },
      };
    }

    case "cone": {
      const length = parseNumberAfter(parts, "length") ?? 5;
      const angle = parseNumberAfter(parts, "angle") ?? 60;
      // Parse "from" and "toward" for direction
      const fromIdx = findKeyword(parts, "from");
      const towardIdx = findKeyword(parts, "toward");
      let dir: { dx: number; dy: number; dz?: number } = { dx: 1, dy: 0 };
      if (fromIdx >= 0) {
        const fromVec = parseVec3(parts, fromIdx + 1);
        if (fromVec) anchorPos = fromVec.pos;
      }
      if (towardIdx >= 0) {
        const towardVec = parseVec3(parts, towardIdx + 1);
        if (towardVec) {
          const dx = towardVec.pos.x - anchorPos.x;
          const dy = towardVec.pos.y - anchorPos.y;
          const dz = towardVec.pos.z - anchorPos.z;
          const mag = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
          dir = { dx: dx / mag, dy: dy / mag, dz: dz / mag };
        }
      }
      return {
        type: "create_effect",
        payload: {
          kind: "spell_cone",
          anchor: { type: "world", pos: anchorPos },
          shape: { type: "cone", lengthCells: length, angleDeg: angle, direction: dir },
          style: baseStyle,
          ttlMs,
        },
      };
    }

    case "line": {
      const fromIdx = findKeyword(parts, "from");
      const toIdx = findKeyword(parts, "to");
      let from = { x: 0, y: 0, z: 0 };
      let to = { x: 5, y: 5, z: 0 };
      if (fromIdx >= 0) {
        const v = parseVec3(parts, fromIdx + 1);
        if (v) from = v.pos;
      }
      if (toIdx >= 0) {
        const v = parseVec3(parts, toIdx + 1);
        if (v) to = v.pos;
      }
      return {
        type: "create_effect",
        payload: {
          kind: "spell_line",
          anchor: { type: "world", pos: from },
          shape: { type: "line", from, to },
          style: baseStyle,
          ttlMs,
        },
      };
    }

    case "box": {
      const sizeIdx = findKeyword(parts, "size");
      let w = 3, h = 3;
      if (sizeIdx >= 0 && sizeIdx + 2 < parts.length) {
        w = parseInt(parts[sizeIdx + 1], 10) || 3;
        h = parseInt(parts[sizeIdx + 2], 10) || 3;
      }
      return {
        type: "create_effect",
        payload: {
          kind: "zone_box",
          anchor: { type: "world", pos: anchorPos },
          shape: { type: "box", widthCells: w, heightCells: h },
          style: baseStyle,
          ttlMs,
        },
      };
    }

    case "impact": {
      const radius = parseNumberAfter(parts, "radius") ?? 2;
      return {
        type: "create_effect",
        payload: {
          kind: "impact_burst",
          anchor: { type: "world", pos: anchorPos },
          shape: { type: "point", radiusCells: radius },
          style: { ...baseStyle, intensity: 1.0 },
          ttlMs: Math.min(ttlMs, 2000),
        },
      };
    }

    case "teleport": {
      return {
        type: "create_effect",
        payload: {
          kind: "teleport",
          anchor: { type: "world", pos: anchorPos },
          shape: { type: "point" },
          style: { ...baseStyle, palette: palette === "neutral" ? "arcane" : palette },
          ttlMs: Math.min(ttlMs, 2000),
        },
      };
    }

    case "melee": {
      const towardIdx = findKeyword(parts, "toward");
      let dir = { dx: 1, dy: 0 };
      if (towardIdx >= 0) {
        const v = parseVec3(parts, towardIdx + 1);
        if (v) {
          const dx = v.pos.x - anchorPos.x;
          const dy = v.pos.y - anchorPos.y;
          const mag = Math.sqrt(dx * dx + dy * dy) || 1;
          dir = { dx: dx / mag, dy: dy / mag };
        }
      }
      return {
        type: "create_effect",
        payload: {
          kind: "melee_swing",
          anchor: { type: "world", pos: anchorPos },
          shape: { type: "point", direction: dir },
          style: { ...baseStyle, palette: palette === "neutral" ? "force" : palette },
          ttlMs: Math.min(ttlMs, 1500),
        },
      };
    }

    case "point": {
      return {
        type: "create_effect",
        payload: {
          kind: "marker",
          anchor: { type: "world", pos: anchorPos },
          shape: { type: "point" },
          style: baseStyle,
          ttlMs,
        },
      };
    }

    case "cylinder": {
      const radius = parseNumberAfter(parts, "radius") ?? 2;
      const height = parseNumberAfter(parts, "height") ?? 3;
      return {
        type: "create_effect",
        payload: {
          kind: "spell_cylinder",
          anchor: { type: "world", pos: anchorPos },
          shape: { type: "cylinder", radiusCells: radius, heightCells: height },
          style: baseStyle,
          ttlMs,
        },
      };
    }

    default:
      return null;
  }
}
