/**
 * Keyboard movement for the selected token on the 3D grid.
 *
 * Key bindings:
 *   W / ArrowUp     → y - 1  (north)
 *   S / ArrowDown   → y + 1  (south)
 *   A / ArrowLeft   → x - 1  (west)
 *   D / ArrowRight  → x + 1  (east)
 *   Space           → z + 1  (ascend)
 *   Shift+Space     → z - 1  (descend)
 *
 * Throttle: max 10 intents per second (100ms cooldown).
 * Focus guard: ignores keys when an input/textarea/select is focused.
 * Intent dispatch: sends MOVE_TOKEN via mcpClient, applies optimistic move,
 * reconciles on ACK (finalize or revert + toast + snap-back).
 */

import type { McpClient } from "./mcpClient.js";
import { useMap3dStore, type Vec3 } from "../store/map3dStore.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface KeyMoveDelta {
  dx: number;
  dy: number;
  dz: number;
}

export interface KeyboardMovementHandle {
  /** Call to remove all event listeners and stop throttle timers. */
  detach: () => void;
}

// ---------------------------------------------------------------------------
// Direction mapping (exported for testing)
// ---------------------------------------------------------------------------

/**
 * Maps a keyboard event to a movement delta, or null if the key is not a
 * movement key. Pure function — no side effects.
 */
export function keyToDelta(key: string, shiftKey: boolean): KeyMoveDelta | null {
  switch (key.toLowerCase()) {
    case "w":
    case "arrowup":
      return { dx: 0, dy: -1, dz: 0 };
    case "s":
    case "arrowdown":
      return { dx: 0, dy: 1, dz: 0 };
    case "a":
    case "arrowleft":
      return { dx: -1, dy: 0, dz: 0 };
    case "d":
    case "arrowright":
      return { dx: 1, dy: 0, dz: 0 };
    case " ":
      return shiftKey
        ? { dx: 0, dy: 0, dz: -1 }
        : { dx: 0, dy: 0, dz: 1 };
    default:
      return null;
  }
}

/**
 * Rotate a horizontal grid delta by the nearest cardinal direction derived
 * from camera yaw (radians). Vertical (dz) movement is unaffected.
 *
 * Yaw = 0 → facing -Z (north in Three.js). Quadrant boundaries at ±π/4.
 *   Quadrant 0 (north): no rotation
 *   Quadrant 1 (west):  rotate 90° CW  → (dx,dy) ↦ ( dy, -dx)
 *   Quadrant 2 (south): rotate 180°    → (dx,dy) ↦ (-dx, -dy)
 *   Quadrant 3 (east):  rotate 270° CW → (dx,dy) ↦ (-dy,  dx)
 */
export function rotateDeltaByYaw(delta: KeyMoveDelta, yaw: number): KeyMoveDelta {
  if (delta.dz !== 0 && delta.dx === 0 && delta.dy === 0) return delta;

  // Normalize yaw to [0, 2π)
  let a = ((yaw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);

  // Determine quadrant (each 90° sector centered on a cardinal direction)
  // 0 = north (yaw ≈ 0),  1 = west (yaw ≈ π/2),
  // 2 = south (yaw ≈ π),  3 = east  (yaw ≈ 3π/2)
  let quadrant: number;
  if (a < Math.PI / 4 || a >= 7 * Math.PI / 4) {
    quadrant = 0; // north
  } else if (a < 3 * Math.PI / 4) {
    quadrant = 1; // west
  } else if (a < 5 * Math.PI / 4) {
    quadrant = 2; // south
  } else {
    quadrant = 3; // east
  }

  const { dx, dy, dz } = delta;
  switch (quadrant) {
    case 0: return { dx, dy, dz };
    case 1: return { dx: dy, dy: -dx, dz };
    case 2: return { dx: -dx, dy: -dy, dz };
    case 3: return { dx: -dy, dy: dx, dz };
    default: return delta;
  }
}

// ---------------------------------------------------------------------------
// Focus guard
// ---------------------------------------------------------------------------

const FOCUS_BLOCK_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/**
 * Returns true if the active element is an input field that should consume
 * keyboard events instead of moving tokens.
 */
export function isFocusBlocked(): boolean {
  const el = document.activeElement;
  if (!el) return false;
  if (FOCUS_BLOCK_TAGS.has(el.tagName)) return true;
  const htmlEl = el as HTMLElement;
  if (htmlEl.contentEditable === "true" || htmlEl.getAttribute("contenteditable") === "true") {
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Throttle
// ---------------------------------------------------------------------------

export const THROTTLE_MS = 100; // 10 intents/sec max

export interface Throttle {
  /** Returns true if the action is allowed (not throttled). */
  tryAcquire: () => boolean;
  /** Reset the throttle state. */
  reset: () => void;
}

export function createThrottle(intervalMs: number): Throttle {
  let lastFiredAt = 0;
  return {
    tryAcquire(): boolean {
      const now = Date.now();
      if (now - lastFiredAt < intervalMs) return false;
      lastFiredAt = now;
      return true;
    },
    reset() {
      lastFiredAt = 0;
    },
  };
}

// ---------------------------------------------------------------------------
// Intent dispatch (reused from MapCanvas3D pattern)
// ---------------------------------------------------------------------------

function dispatchKeyboardMove(
  tokenId: string,
  from: Vec3,
  to: Vec3,
  delta: KeyMoveDelta,
  mcpClient: McpClient | null
): void {
  const store = useMap3dStore.getState();

  if (!mcpClient) {
    // Local-only mode
    const localOpId = `kb-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    store.optimisticMove(tokenId, to, localOpId);
    store.finalizeMove(localOpId);
    return;
  }

  // Use MOVE_TOKEN_DIR (v2) for directional movement with jump support
  const jumpHeight = store.jumpHeight;
  const payload: Record<string, unknown> = {
    id: tokenId,
    dir: { dx: delta.dx, dy: delta.dy, dz: delta.dz },
    cause: "keys",
  };
  if (jumpHeight > 0) {
    payload.jumpHeight = jumpHeight;
  }

  const { opId, promise } = mcpClient.sendIntent("MOVE_TOKEN_DIR", payload);

  if (!opId) {
    promise.catch((err: Error) => {
      store.showToast("error", err.message);
    });
    return;
  }

  store.optimisticMove(tokenId, to, opId);

  promise
    .then((ack) => {
      const s = useMap3dStore.getState();
      if (ack.accepted) {
        s.finalizeMove(opId);
      } else {
        s.revertMove(opId);
        const msg = (ack as Record<string, unknown>).message as string | undefined;
        const reason = msg ?? ack.reason ?? "Move rejected";
        s.showToast("error", `Move rejected: ${reason}`);
      }
    })
    .catch((err: Error) => {
      const s = useMap3dStore.getState();
      s.revertMove(opId);
      s.showToast("error", `Move failed: ${err.message}`);
    });
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------

/**
 * Attaches keydown listeners to the given container element for WASD / arrow /
 * space movement of the currently selected token.
 *
 * Returns a handle with a `detach()` method to clean up listeners.
 */
export function attachKeyHandlers(
  containerEl: HTMLElement | Window,
  mcpClient: McpClient | null
): KeyboardMovementHandle {
  const throttle = createThrottle(THROTTLE_MS);

  const onKeyDown = (e: Event) => {
    const ke = e as KeyboardEvent;

    // Focus guard — do not intercept when typing in form fields
    if (isFocusBlocked()) return;

    const rawDelta = keyToDelta(ke.key, ke.shiftKey);
    if (!rawDelta) return;

    // Prevent default scrolling for arrow keys and space
    ke.preventDefault();

    // Throttle
    if (!throttle.tryAcquire()) return;

    // Read current state
    const state = useMap3dStore.getState();
    const { selectedId, byId, meta, cameraYaw } = state;
    if (!selectedId) return;

    const token = byId[selectedId];
    if (!token) return;

    // Rotate horizontal movement by camera yaw (works in both orbit and FP modes)
    const delta = rotateDeltaByYaw(rawDelta, cameraYaw);

    const to: Vec3 = {
      x: token.pos.x + delta.dx,
      y: token.pos.y + delta.dy,
      z: token.pos.z + delta.dz,
    };

    // Client-side bounds check — skip sending obviously out-of-bounds intents
    if (to.x < 0 || to.x >= meta.w) return;
    if (to.y < 0 || to.y >= meta.h) return;
    if (to.z < 0 || to.z >= meta.d) return;

    dispatchKeyboardMove(selectedId, token.pos, to, delta, mcpClient);
  };

  containerEl.addEventListener("keydown", onKeyDown);

  return {
    detach() {
      containerEl.removeEventListener("keydown", onKeyDown);
      throttle.reset();
    },
  };
}
