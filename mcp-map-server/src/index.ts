import { MapServer } from "./server.js";

const PORT = parseInt(process.env.MAP_SERVER_PORT ?? "9090", 10);
const W = parseInt(process.env.MAP_WIDTH ?? "20", 10);
const H = parseInt(process.env.MAP_HEIGHT ?? "15", 10);
const D = parseInt(process.env.MAP_DEPTH ?? "4", 10);

const server = new MapServer({ port: PORT, mapWidth: W, mapHeight: H, mapDepth: D });

// Seed a few demo tokens
server.game.spawnToken({ name: "Fighter", color: "#3498db", fly: false, at: { x: 5, y: 7, z: 0 } });
server.game.spawnToken({ name: "Rogue", color: "#2ecc71", fly: false, at: { x: 6, y: 8, z: 0 } });
server.game.spawnToken({ name: "Eagle", color: "#f1c40f", fly: true, at: { x: 10, y: 5, z: 1 } });
server.game.createBlock(8, 7, 0);
server.game.createBlock(8, 8, 0);
server.game.createBlock(8, 9, 0);

console.log("[mcp-map] Demo tokens spawned, wall at x=8 y=7..9 z=0");

server.start().catch((err) => {
  console.error("[mcp-map] Failed to start:", err);
  process.exit(1);
});
