import { useRef, useEffect, useCallback } from "react";
import { useMapStore } from "../store/map-store.js";
import { drawScene } from "../lib/draw.js";

const TOKEN_COLORS = ["#e74c3c", "#3498db", "#2ecc71", "#9b59b6", "#e67e22", "#1abc9c"];

export function MapCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    type: "pan" | "token";
    startX: number;
    startY: number;
    tokenId?: string;
    tokenStartX?: number;
    tokenStartY?: number;
  } | null>(null);
  const rafRef = useRef<number>(0);

  const scene = useMapStore((s) => s.scene);
  const camera = useMapStore((s) => s.camera);
  const selectedTokenId = useMapStore((s) => s.selectedTokenId);
  const pings = useMapStore((s) => s.pings);
  const activeTool = useMapStore((s) => s.activeTool);
  const panCamera = useMapStore((s) => s.panCamera);
  const zoomCamera = useMapStore((s) => s.zoomCamera);
  const selectToken = useMapStore((s) => s.selectToken);
  const moveToken = useMapStore((s) => s.moveToken);
  const addToken = useMapStore((s) => s.addToken);
  const sendPing = useMapStore((s) => s.sendPing);

  // -- Canvas resize --------------------------------------------------------
  const resize = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = container.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;
    const ctx = canvas.getContext("2d");
    if (ctx) ctx.scale(dpr, dpr);
  }, []);

  useEffect(() => {
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [resize]);

  // -- Render loop ----------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const draw = () => {
      const container = containerRef.current;
      if (!scene || !container) return;
      const rect = container.getBoundingClientRect();
      drawScene(ctx, {
        scene,
        camera,
        selectedTokenId,
        pings,
        canvasWidth: rect.width,
        canvasHeight: rect.height,
      });
      rafRef.current = requestAnimationFrame(draw);
    };

    rafRef.current = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafRef.current);
  }, [scene, camera, selectedTokenId, pings]);

  // -- Screen to world coords -----------------------------------------------
  const screenToWorld = useCallback(
    (clientX: number, clientY: number) => {
      const container = containerRef.current;
      if (!container) return { x: 0, y: 0 };
      const rect = container.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      return {
        x: (sx - camera.x) / camera.zoom,
        y: (sy - camera.y) / camera.zoom,
      };
    },
    [camera]
  );

  // -- Hit test token -------------------------------------------------------
  const hitTestToken = useCallback(
    (wx: number, wy: number) => {
      if (!scene) return null;
      const cellPx = scene.grid.cellPx;
      for (let i = scene.tokens.length - 1; i >= 0; i--) {
        const t = scene.tokens[i];
        if (!t.visible) continue;
        const cx = t.x + (t.width * cellPx) / 2;
        const cy = t.y + (t.height * cellPx) / 2;
        const r = (Math.min(t.width, t.height) * cellPx) / 2;
        const dx = wx - cx;
        const dy = wy - cy;
        if (dx * dx + dy * dy <= r * r) return t.id;
      }
      return null;
    },
    [scene]
  );

  // -- Pointer handlers -----------------------------------------------------
  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      const { x: wx, y: wy } = screenToWorld(e.clientX, e.clientY);

      if (activeTool === "ping") {
        sendPing(wx, wy);
        return;
      }

      if (activeTool === "token_add") {
        const cellPx = scene?.grid.cellPx ?? 70;
        const snappedX = Math.floor(wx / cellPx) * cellPx;
        const snappedY = Math.floor(wy / cellPx) * cellPx;
        const color = TOKEN_COLORS[Math.floor(Math.random() * TOKEN_COLORS.length)];
        addToken("New", snappedX, snappedY, color);
        return;
      }

      // Select tool
      const hitId = hitTestToken(wx, wy);
      if (hitId) {
        selectToken(hitId);
        const token = scene?.tokens.find((t) => t.id === hitId);
        if (token) {
          dragRef.current = {
            type: "token",
            startX: e.clientX,
            startY: e.clientY,
            tokenId: hitId,
            tokenStartX: token.x,
            tokenStartY: token.y,
          };
        }
      } else {
        selectToken(null);
        dragRef.current = {
          type: "pan",
          startX: e.clientX,
          startY: e.clientY,
        };
      }

      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    [activeTool, screenToWorld, hitTestToken, selectToken, sendPing, addToken, scene]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!dragRef.current) return;
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;

      if (dragRef.current.type === "pan") {
        panCamera(dx, dy);
        dragRef.current.startX = e.clientX;
        dragRef.current.startY = e.clientY;
      } else if (dragRef.current.type === "token" && dragRef.current.tokenId) {
        const newX = dragRef.current.tokenStartX! + dx / camera.zoom;
        const newY = dragRef.current.tokenStartY! + dy / camera.zoom;
        // Snap to grid
        const cellPx = scene?.grid.cellPx ?? 70;
        const snappedX = Math.round(newX / cellPx) * cellPx;
        const snappedY = Math.round(newY / cellPx) * cellPx;
        moveToken(dragRef.current.tokenId, snappedX, snappedY);
      }
    },
    [panCamera, moveToken, camera.zoom, scene]
  );

  const onPointerUp = useCallback(() => {
    dragRef.current = null;
  }, []);

  const onWheel = useCallback(
    (e: React.WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      zoomCamera(factor, cx, cy);
    },
    [zoomCamera]
  );

  return (
    <div
      ref={containerRef}
      className="absolute inset-0"
      style={{ cursor: activeTool === "ping" ? "crosshair" : activeTool === "token_add" ? "cell" : "default" }}
    >
      <canvas
        ref={canvasRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onWheel={onWheel}
        className="block"
      />
    </div>
  );
}
