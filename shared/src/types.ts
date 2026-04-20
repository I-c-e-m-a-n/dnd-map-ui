import { z } from "zod";

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

export const Vec2Schema = z.object({
  x: z.number(),
  y: z.number(),
});
export type Vec2 = z.infer<typeof Vec2Schema>;

export const ColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);

// ---------------------------------------------------------------------------
// Token
// ---------------------------------------------------------------------------

export const TokenSchema = z.object({
  id: z.string(),
  label: z.string(),
  x: z.number(),
  y: z.number(),
  width: z.number().positive().default(1),
  height: z.number().positive().default(1),
  color: ColorSchema.default("#e74c3c"),
  layer: z.enum(["map", "tokens", "gm"]).default("tokens"),
  visible: z.boolean().default(true),
  conditions: z.array(z.string()).default([]),
});
export type Token = z.infer<typeof TokenSchema>;

// ---------------------------------------------------------------------------
// Wall
// ---------------------------------------------------------------------------

export const WallSchema = z.object({
  id: z.string(),
  x1: z.number(),
  y1: z.number(),
  x2: z.number(),
  y2: z.number(),
  wallType: z.enum(["wall", "door", "window"]).default("wall"),
  blocksVision: z.boolean().default(true),
  blocksMovement: z.boolean().default(true),
  doorOpen: z.boolean().default(false),
});
export type Wall = z.infer<typeof WallSchema>;

// ---------------------------------------------------------------------------
// Fog
// ---------------------------------------------------------------------------

export const FogRectSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
});
export type FogRect = z.infer<typeof FogRectSchema>;

export const FogStateSchema = z.object({
  mode: z.enum(["hidden", "revealed"]).default("hidden"),
  revealedRects: z.array(FogRectSchema).default([]),
});
export type FogState = z.infer<typeof FogStateSchema>;

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------

export const GridConfigSchema = z.object({
  cellPx: z.number().positive().default(70),
  cols: z.number().int().positive().default(20),
  rows: z.number().int().positive().default(15),
  color: ColorSchema.default("#2a2a2a"),
});
export type GridConfig = z.infer<typeof GridConfigSchema>;

export const SceneSchema = z.object({
  id: z.string(),
  name: z.string(),
  grid: GridConfigSchema,
  tokens: z.array(TokenSchema).default([]),
  walls: z.array(WallSchema).default([]),
  fog: FogStateSchema.default({}),
  bgColor: ColorSchema.default("#1a1a2e"),
  version: z.number().int().nonnegative().default(0),
});
export type Scene = z.infer<typeof SceneSchema>;
