export * from "./types.js";

// Re-export legacy (v0) protocol, excluding names that clash with MCP protocol.
// Conflicting names: C2S_Ping, S2C_Error, S2C_Pong — MCP versions take precedence.
export {
  C2S_LoadScene,
  C2S_MoveToken,
  C2S_AddToken,
  C2S_RemoveToken,
  C2S_AddWall,
  C2S_RemoveWall,
  C2S_RevealFog,
  C2S_HideFog,
  C2S_Ping as LegacyC2S_Ping,
  ClientMessageSchema,
  type ClientMessage,
  S2C_SceneSnapshot,
  S2C_SceneDelta,
  S2C_Error as LegacyS2C_Error,
  S2C_Pong as LegacyS2C_Pong,
  ServerMessageSchema,
  type ServerMessage,
} from "./protocol.js";

// MCP protocol (v2) — canonical exports
export * from "./mcp/protocol.js";

// Materials, conditions, biomes, procgen schemas (v3)
export * from "./mcp/materials.js";

// Voxel subsystem — chunked storage, codec, compression (v4)
export * from "./voxel/index.js";
