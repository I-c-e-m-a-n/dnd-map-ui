/**
 * Text command parser for the MCP Map Server.
 *
 * Parses slash commands from TEXT_COMMAND intents and returns structured
 * sub-intents that the server can execute through existing handlers.
 *
 * Supported commands:
 *   /spawn Name [color] [x y z]   — spawn a token (color defaults to random)
 *   /fly on|off                    — toggle fly on selected token
 *   /block x y z                   — create a blocked cell
 *   /unblock x y z                 — remove a blocked cell
 *   /tp x y z                      — teleport selected token (debug, skips adjacency)
 *   /tp TokenName                  — teleport selected token to nearest empty cell adjacent to named token (case-sensitive)
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ParsedCommand =
  | { cmd: "spawn"; name: string; color: string; at?: { x: number; y: number; z: number } }
  | { cmd: "fly"; tokenId: string; value: boolean }
  | { cmd: "block"; x: number; y: number; z: number }
  | { cmd: "unblock"; x: number; y: number; z: number }
  | { cmd: "tp"; tokenId: string; x: number; y: number; z: number }
  | { cmd: "tp_near"; tokenId: string; targetName: string }
  | { cmd: "kill"; tokenId: string };

export type ParseResult =
  | { ok: true; command: ParsedCommand }
  | { ok: false; error: string };

// ---------------------------------------------------------------------------
// Random color palette for spawned tokens
// ---------------------------------------------------------------------------

const TOKEN_COLORS = [
  "#e74c3c", "#3498db", "#2ecc71", "#9b59b6",
  "#f39c12", "#1abc9c", "#e67e22", "#34495e",
  "#e91e63", "#00bcd4", "#8bc34a", "#ff5722",
];

function randomColor(): string {
  return TOKEN_COLORS[Math.floor(Math.random() * TOKEN_COLORS.length)];
}

// ---------------------------------------------------------------------------
// Parsing helpers
// ---------------------------------------------------------------------------

function parseInt3(args: string[], startIdx: number): { x: number; y: number; z: number } | null {
  if (args.length < startIdx + 3) return null;
  const x = Number(args[startIdx]);
  const y = Number(args[startIdx + 1]);
  const z = Number(args[startIdx + 2]);
  if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z)) return null;
  return { x, y, z };
}

function isHexColor(s: string): boolean {
  return /^#[0-9a-fA-F]{3,8}$/.test(s);
}

// ---------------------------------------------------------------------------
// Main parser (exported for testing)
// ---------------------------------------------------------------------------

/**
 * Parse a text command string into a structured command.
 * The `selectedTokenId` is required for commands that operate on the
 * currently selected token (/fly, /tp).
 */
export function parseTextCommand(
  text: string,
  selectedTokenId: string | null
): ParseResult {
  const trimmed = text.trim();
  if (!trimmed.startsWith("/")) {
    return { ok: false, error: "Commands must start with /" };
  }

  const parts = trimmed.split(/\s+/);
  const verb = parts[0].toLowerCase();

  switch (verb) {
    // ----- /spawn Name [color] [x y z] ------------------------------------
    case "/spawn": {
      if (parts.length < 2) {
        return { ok: false, error: "Usage: /spawn Name [#color] [x y z]" };
      }
      const name = parts[1];
      let color = randomColor();
      let atIdx = 2;

      if (parts.length > 2 && isHexColor(parts[2])) {
        color = parts[2];
        atIdx = 3;
      }

      const at = parseInt3(parts, atIdx) ?? undefined;

      return { ok: true, command: { cmd: "spawn", name, color, at } };
    }

    // ----- /fly on|off ---------------------------------------------------
    case "/fly": {
      if (parts.length < 2 || !["on", "off"].includes(parts[1].toLowerCase())) {
        return { ok: false, error: "Usage: /fly on|off" };
      }
      if (!selectedTokenId) {
        return { ok: false, error: "No token selected for /fly" };
      }
      return {
        ok: true,
        command: { cmd: "fly", tokenId: selectedTokenId, value: parts[1].toLowerCase() === "on" },
      };
    }

    // ----- /block x y z --------------------------------------------------
    case "/block": {
      const pos = parseInt3(parts, 1);
      if (!pos) {
        return { ok: false, error: "Usage: /block x y z" };
      }
      return { ok: true, command: { cmd: "block", x: pos.x, y: pos.y, z: pos.z } };
    }

    // ----- /unblock x y z ------------------------------------------------
    case "/unblock": {
      const pos = parseInt3(parts, 1);
      if (!pos) {
        return { ok: false, error: "Usage: /unblock x y z" };
      }
      return { ok: true, command: { cmd: "unblock", x: pos.x, y: pos.y, z: pos.z } };
    }

    // ----- /tp x y z  OR  /tp TokenName --------------------------------
    case "/tp": {
      if (parts.length < 2) {
        return { ok: false, error: "Usage: /tp x y z  OR  /tp TokenName" };
      }
      if (!selectedTokenId) {
        return { ok: false, error: "No token selected for /tp" };
      }
      // Try coordinate form first (3 integers)
      const pos = parseInt3(parts, 1);
      if (pos) {
        return {
          ok: true,
          command: { cmd: "tp", tokenId: selectedTokenId, x: pos.x, y: pos.y, z: pos.z },
        };
      }
      // Single non-integer argument: treat as case-sensitive token name
      if (parts.length === 2) {
        return {
          ok: true,
          command: { cmd: "tp_near", tokenId: selectedTokenId, targetName: parts[1] },
        };
      }
      return { ok: false, error: "Usage: /tp x y z  OR  /tp TokenName" };
    }

    // ----- /kill — delete selected token -----------------------------------
    case "/kill": {
      if (!selectedTokenId) {
        return { ok: false, error: "No token selected for /kill" };
      }
      return { ok: true, command: { cmd: "kill", tokenId: selectedTokenId } };
    }

    default:
      return { ok: false, error: `Unknown command: ${verb}` };
  }
}
