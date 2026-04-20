/**
 * Tests for ChunkStore — chunked terrain/fog storage.
 */

import { describe, it, expect } from "vitest";
import { ChunkStore } from "./chunk-store.js";

describe("ChunkStore", () => {
  it("detects huge maps correctly", () => {
    expect(ChunkStore.isHugeMap(80, 80, 4)).toBe(false);
    expect(ChunkStore.isHugeMap(200, 200, 16)).toBe(false); // exactly at threshold
    expect(ChunkStore.isHugeMap(200, 200, 17)).toBe(true);
    expect(ChunkStore.isHugeMap(500, 500, 500)).toBe(true);
  });

  it("get/set terrain within bounds", () => {
    const store = new ChunkStore(64, 64, 4, { cw: 32, ch: 32, cd: 4 });
    store.setTerrain(10, 20, 1, 5);
    expect(store.getTerrain(10, 20, 1)).toBe(5);
    expect(store.getTerrain(10, 20, 0)).toBe(0);
  });

  it("get/set fog within bounds", () => {
    const store = new ChunkStore(64, 64, 4, { cw: 32, ch: 32, cd: 4 });
    store.setFog(5, 5, 0, 1);
    expect(store.getFog(5, 5, 0)).toBe(1);
    expect(store.getFog(5, 5, 1)).toBe(0);
  });

  it("out-of-bounds get returns 0", () => {
    const store = new ChunkStore(32, 32, 4, { cw: 32, ch: 32, cd: 4 });
    expect(store.getTerrain(-1, 0, 0)).toBe(0);
    expect(store.getTerrain(32, 0, 0)).toBe(0);
    expect(store.getTerrain(0, 32, 0)).toBe(0);
    expect(store.getTerrain(0, 0, 4)).toBe(0);
  });

  it("out-of-bounds set is silently ignored", () => {
    const store = new ChunkStore(32, 32, 4, { cw: 32, ch: 32, cd: 4 });
    store.setTerrain(-1, 0, 0, 5);
    store.setTerrain(32, 0, 0, 5);
    // Should not throw
  });

  it("handles cross-chunk boundaries", () => {
    const store = new ChunkStore(64, 64, 8, { cw: 32, ch: 32, cd: 4 });
    // Set in chunk (0,0,0)
    store.setTerrain(31, 31, 3, 7);
    expect(store.getTerrain(31, 31, 3)).toBe(7);
    // Set in chunk (1,1,1)
    store.setTerrain(32, 32, 4, 9);
    expect(store.getTerrain(32, 32, 4)).toBe(9);
    // Previous value untouched
    expect(store.getTerrain(31, 31, 3)).toBe(7);
  });

  it("loadFromMonolithic and toMonolithic round-trip", () => {
    const w = 40, h = 40, d = 4;
    const vol = w * h * d;
    const terrain = new Uint8Array(vol);
    const fog = new Uint8Array(vol);

    // Fill with pattern
    for (let i = 0; i < vol; i++) {
      terrain[i] = i % 16;
      fog[i] = i % 2;
    }

    const store = new ChunkStore(w, h, d, { cw: 16, ch: 16, cd: 4 });
    store.loadFromMonolithic(terrain, fog);

    const outTerrain = store.toMonolithicTerrain();
    const outFog = store.toMonolithicFog();

    expect(outTerrain).toEqual(terrain);
    expect(outFog).toEqual(fog);
  });

  it("encodeChunkedSnapshot and loadFromChunkedSnapshot round-trip", () => {
    const w = 48, h = 48, d = 8;
    const store = new ChunkStore(w, h, d, { cw: 16, ch: 16, cd: 4 });

    // Write some data
    store.setTerrain(5, 5, 0, 3);
    store.setTerrain(20, 20, 2, 7);
    store.setTerrain(40, 40, 6, 12);
    store.setFog(10, 10, 0, 1);
    store.setFog(30, 30, 4, 1);

    const snap = store.encodeChunkedSnapshot();

    // Create new store and load
    const store2 = new ChunkStore(w, h, d, { cw: 16, ch: 16, cd: 4 });
    store2.loadFromChunkedSnapshot(snap);

    expect(store2.getTerrain(5, 5, 0)).toBe(3);
    expect(store2.getTerrain(20, 20, 2)).toBe(7);
    expect(store2.getTerrain(40, 40, 6)).toBe(12);
    expect(store2.getFog(10, 10, 0)).toBe(1);
    expect(store2.getFog(30, 30, 4)).toBe(1);
    expect(store2.getTerrain(0, 0, 0)).toBe(0);
  });

  it("encodeChunkedSnapshot skips all-zero chunks", () => {
    const store = new ChunkStore(64, 64, 4, { cw: 32, ch: 32, cd: 4 });
    // Only write to one chunk region
    store.setTerrain(5, 5, 0, 1);

    const snap = store.encodeChunkedSnapshot();
    // Should have only 1 terrain chunk (the one with data)
    expect(snap.terrainChunks.length).toBe(1);
    expect(snap.terrainChunks[0].cx).toBe(0);
    expect(snap.terrainChunks[0].cy).toBe(0);
    expect(snap.terrainChunks[0].cz).toBe(0);
    // Fog should have 0 chunks (all zero)
    expect(snap.fogChunks.length).toBe(0);
  });

  it("tracks dirty chunks", () => {
    const store = new ChunkStore(64, 64, 4, { cw: 32, ch: 32, cd: 4 });
    store.setTerrain(5, 5, 0, 1);
    store.setTerrain(40, 40, 0, 2); // different chunk

    const dirty = store.getDirtyTerrainChunks();
    expect(dirty.length).toBe(2);
    expect(dirty).toContain("0,0,0");
    expect(dirty).toContain("1,1,0");

    store.clearDirty();
    expect(store.getDirtyTerrainChunks().length).toBe(0);
  });

  it("reset clears all data", () => {
    const store = new ChunkStore(32, 32, 4, { cw: 32, ch: 32, cd: 4 });
    store.setTerrain(5, 5, 0, 7);
    store.setFog(5, 5, 0, 1);
    store.reset();
    expect(store.getTerrain(5, 5, 0)).toBe(0);
    expect(store.getFog(5, 5, 0)).toBe(0);
  });

  it("estimateMemoryMB returns correct value", () => {
    const mb = ChunkStore.estimateMemoryMB(500, 500, 500);
    // 500^3 * 2 / 1024^2 ≈ 238.4 MB
    expect(mb).toBeGreaterThan(200);
    expect(mb).toBeLessThan(250);
  });

  it("chunkMeta is stored correctly", () => {
    const store = new ChunkStore(100, 100, 16, { cw: 32, ch: 32, cd: 8 });
    expect(store.chunkMeta).toEqual({ cw: 32, ch: 32, cd: 8 });
    expect(store.chunksX).toBe(4); // ceil(100/32) = 4
    expect(store.chunksY).toBe(4);
    expect(store.chunksZ).toBe(2); // ceil(16/8) = 2
  });
});
