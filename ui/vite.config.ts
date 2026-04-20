import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    allowedHosts: ['.ngrok-free.dev'],
    host: true, // Listen on 0.0.0.0 — allows LAN/mobile access
    port: 5173,
    proxy: {
      "/ws": {
        target: "ws://localhost:9090",
        ws: true,
        rewriteWsUrl: () => "ws://localhost:9090",
      },
    },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    globals: true,
  },
});