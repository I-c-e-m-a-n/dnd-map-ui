import { z } from "zod";
import { TokenSchema, WallSchema, FogRectSchema, SceneSchema } from "./types.js";

// ---------------------------------------------------------------------------
// Client → Server messages
// ---------------------------------------------------------------------------

export const C2S_LoadScene = z.object({
  type: z.literal("load_scene"),
  sceneId: z.string(),
});

export const C2S_MoveToken = z.object({
  type: z.literal("move_token"),
  tokenId: z.string(),
  x: z.number(),
  y: z.number(),
});

export const C2S_AddToken = z.object({
  type: z.literal("add_token"),
  token: TokenSchema.omit({ id: true }),
});

export const C2S_RemoveToken = z.object({
  type: z.literal("remove_token"),
  tokenId: z.string(),
});

export const C2S_AddWall = z.object({
  type: z.literal("add_wall"),
  wall: WallSchema.omit({ id: true }),
});

export const C2S_RemoveWall = z.object({
  type: z.literal("remove_wall"),
  wallId: z.string(),
});

export const C2S_RevealFog = z.object({
  type: z.literal("reveal_fog"),
  rect: FogRectSchema,
});

export const C2S_HideFog = z.object({
  type: z.literal("hide_fog"),
  rect: FogRectSchema,
});

export const C2S_Ping = z.object({
  type: z.literal("ping"),
  x: z.number(),
  y: z.number(),
});

export const ClientMessageSchema = z.discriminatedUnion("type", [
  C2S_LoadScene,
  C2S_MoveToken,
  C2S_AddToken,
  C2S_RemoveToken,
  C2S_AddWall,
  C2S_RemoveWall,
  C2S_RevealFog,
  C2S_HideFog,
  C2S_Ping,
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

// ---------------------------------------------------------------------------
// Server → Client messages
// ---------------------------------------------------------------------------

export const S2C_SceneSnapshot = z.object({
  type: z.literal("scene_snapshot"),
  scene: SceneSchema,
});

export const S2C_SceneDelta = z.object({
  type: z.literal("scene_delta"),
  sceneId: z.string(),
  version: z.number().int(),
  ops: z.array(
    z.object({
      op: z.enum(["add", "remove", "replace"]),
      path: z.string(),
      value: z.unknown().optional(),
    })
  ),
});

export const S2C_Error = z.object({
  type: z.literal("error"),
  code: z.string(),
  message: z.string(),
});

export const S2C_Pong = z.object({
  type: z.literal("pong"),
  x: z.number(),
  y: z.number(),
  sender: z.string(),
});

export const ServerMessageSchema = z.discriminatedUnion("type", [
  S2C_SceneSnapshot,
  S2C_SceneDelta,
  S2C_Error,
  S2C_Pong,
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;
