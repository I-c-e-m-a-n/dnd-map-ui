#!/usr/bin/env bash
#
# smoke_map_mvp.sh — MVP smoke test runner
#
# Runs unit tests, starts the MCP server in background, executes the headless
# smoke client against it, then tears everything down.
#
# Usage: ./scripts/smoke_map_mvp.sh
#
# Exit code 0 = all green, non-zero = failure.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

SMOKE_PORT=19292
SERVER_PID=""

cleanup() {
  if [[ -n "$SERVER_PID" ]]; then
    echo ""
    echo "[smoke] Stopping server (pid $SERVER_PID)..."
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

# -----------------------------------------------------------------------
# Step 1: Unit tests
# -----------------------------------------------------------------------
echo "========================================"
echo "  Step 1: Unit tests (pnpm test)"
echo "========================================"
pnpm -r test
echo ""
echo "[smoke] Unit tests passed."

# -----------------------------------------------------------------------
# Step 2: Start MCP server on ephemeral port
# -----------------------------------------------------------------------
echo ""
echo "========================================"
echo "  Step 2: Start MCP server (:$SMOKE_PORT)"
echo "========================================"
MAP_SERVER_PORT=$SMOKE_PORT pnpm --filter @dnd-map/server start &
SERVER_PID=$!

# Wait for server to be ready (poll for open port)
echo "[smoke] Waiting for server to listen on port $SMOKE_PORT..."
for i in $(seq 1 30); do
  if lsof -i ":$SMOKE_PORT" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "[smoke] Server ready."
    break
  fi
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "[smoke] Server process died."
    exit 1
  fi
  sleep 0.3
done

if ! lsof -i ":$SMOKE_PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "[smoke] Timed out waiting for server."
  exit 1
fi

# -----------------------------------------------------------------------
# Step 3: Run headless smoke client
# -----------------------------------------------------------------------
echo ""
echo "========================================"
echo "  Step 3: Smoke client"
echo "========================================"
node scripts/smoke_client.mjs "ws://localhost:$SMOKE_PORT"

echo ""
echo "========================================"
echo "  All smoke checks passed."
echo "========================================"
