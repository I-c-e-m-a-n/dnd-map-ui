/**
 * 2D/3D Simplex-like noise implementation for procedural terrain generation.
 *
 * Lightweight custom implementation — no external dependencies.
 * Uses permutation table seeded from SeededRNG for determinism.
 * Includes fBm (fractional Brownian motion) for natural-looking terrain.
 */

import { SeededRNG } from "./rng.js";

// ---------------------------------------------------------------------------
// Permutation table (seeded)
// ---------------------------------------------------------------------------

function buildPermutation(rng: SeededRNG): Uint8Array {
  const p = new Uint8Array(512);
  // Fill 0-255
  for (let i = 0; i < 256; i++) p[i] = i;
  // Fisher-Yates shuffle first 256
  for (let i = 255; i > 0; i--) {
    const j = rng.int(0, i);
    [p[i], p[j]] = [p[j], p[i]];
  }
  // Mirror for overflow
  for (let i = 0; i < 256; i++) p[i + 256] = p[i];
  return p;
}

// Gradient vectors for 2D
const GRAD2 = [
  [1, 1], [-1, 1], [1, -1], [-1, -1],
  [1, 0], [-1, 0], [0, 1], [0, -1],
];

// Gradient vectors for 3D
const GRAD3 = [
  [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
  [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
  [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
];

function dot2(g: number[], x: number, y: number): number {
  return g[0] * x + g[1] * y;
}

function dot3(g: number[], x: number, y: number, z: number): number {
  return g[0] * x + g[1] * y + g[2] * z;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + t * (b - a);
}

// ---------------------------------------------------------------------------
// Noise2D class
// ---------------------------------------------------------------------------

export class Noise2D {
  private perm: Uint8Array;

  constructor(rng: SeededRNG) {
    this.perm = buildPermutation(rng);
  }

  /** Perlin noise at (x, y). Returns value in approximately [-1, 1]. */
  sample(x: number, y: number): number {
    const p = this.perm;
    const X = Math.floor(x) & 255;
    const Y = Math.floor(y) & 255;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const u = fade(xf);
    const v = fade(yf);

    const aa = p[p[X] + Y];
    const ab = p[p[X] + Y + 1];
    const ba = p[p[X + 1] + Y];
    const bb = p[p[X + 1] + Y + 1];

    const g00 = GRAD2[aa % 8];
    const g10 = GRAD2[ba % 8];
    const g01 = GRAD2[ab % 8];
    const g11 = GRAD2[bb % 8];

    const n00 = dot2(g00, xf, yf);
    const n10 = dot2(g10, xf - 1, yf);
    const n01 = dot2(g01, xf, yf - 1);
    const n11 = dot2(g11, xf - 1, yf - 1);

    return lerp(lerp(n00, n10, u), lerp(n01, n11, u), v);
  }

  /**
   * Fractional Brownian motion — layered noise for natural terrain.
   * @param x - X coordinate
   * @param y - Y coordinate
   * @param octaves - Number of noise layers (more = more detail)
   * @param lacunarity - Frequency multiplier per octave (typically 2.0)
   * @param persistence - Amplitude multiplier per octave (typically 0.5)
   * @returns Value in approximately [-1, 1]
   */
  fbm(x: number, y: number, octaves: number = 4, lacunarity: number = 2.0, persistence: number = 0.5): number {
    let value = 0;
    let amplitude = 1;
    let frequency = 1;
    let maxAmplitude = 0;

    for (let i = 0; i < octaves; i++) {
      value += this.sample(x * frequency, y * frequency) * amplitude;
      maxAmplitude += amplitude;
      amplitude *= persistence;
      frequency *= lacunarity;
    }

    return value / maxAmplitude;
  }
}

// ---------------------------------------------------------------------------
// Noise3D class
// ---------------------------------------------------------------------------

export class Noise3D {
  private perm: Uint8Array;

  constructor(rng: SeededRNG) {
    this.perm = buildPermutation(rng);
  }

  /** Perlin noise at (x, y, z). Returns value in approximately [-1, 1]. */
  sample(x: number, y: number, z: number): number {
    const p = this.perm;
    const X = Math.floor(x) & 255;
    const Y = Math.floor(y) & 255;
    const Z = Math.floor(z) & 255;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const zf = z - Math.floor(z);
    const u = fade(xf);
    const v = fade(yf);
    const w = fade(zf);

    const A = p[X] + Y;
    const AA = p[A] + Z;
    const AB = p[A + 1] + Z;
    const B = p[X + 1] + Y;
    const BA = p[B] + Z;
    const BB = p[B + 1] + Z;

    return lerp(
      lerp(
        lerp(dot3(GRAD3[p[AA] % 12], xf, yf, zf), dot3(GRAD3[p[BA] % 12], xf - 1, yf, zf), u),
        lerp(dot3(GRAD3[p[AB] % 12], xf, yf - 1, zf), dot3(GRAD3[p[BB] % 12], xf - 1, yf - 1, zf), u),
        v,
      ),
      lerp(
        lerp(dot3(GRAD3[p[AA + 1] % 12], xf, yf, zf - 1), dot3(GRAD3[p[BA + 1] % 12], xf - 1, yf, zf - 1), u),
        lerp(dot3(GRAD3[p[AB + 1] % 12], xf, yf - 1, zf - 1), dot3(GRAD3[p[BB + 1] % 12], xf - 1, yf - 1, zf - 1), u),
        v,
      ),
      w,
    );
  }

  fbm(x: number, y: number, z: number, octaves: number = 4, lacunarity: number = 2.0, persistence: number = 0.5): number {
    let value = 0;
    let amplitude = 1;
    let frequency = 1;
    let maxAmplitude = 0;

    for (let i = 0; i < octaves; i++) {
      value += this.sample(x * frequency, y * frequency, z * frequency) * amplitude;
      maxAmplitude += amplitude;
      amplitude *= persistence;
      frequency *= lacunarity;
    }

    return value / maxAmplitude;
  }
}
