# Audit Runbook — 3D VTT

One-command sequences to verify the system is healthy.

---

## Prerequisites

- Node.js 18+
- pnpm 8+
- All dependencies installed: `pnpm install` from repo root

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `MCP_PORT` | 9090 | WebSocket port for MCP Map Server |
| `AGENT_HTTP_PORT` | 3001 | HTTP port for World Ops Agent |
| `AGENT_MCP_URL` | `ws://localhost:9090` | MCP server URL for agent |

---

## 1. Typecheck All Packages

```bash
pnpm --filter @dnd-map/shared run typecheck
pnpm --filter @dnd-map/server run typecheck
pnpm --filter @dnd-map/ui run typecheck
pnpm --filter @dnd-map/world-ops-agent run typecheck
```

**Expected:** All exit 0 with no output (clean).

## 2. Run All Unit + Integration Tests

```bash
pnpm test
```

Or per-package:

```bash
pnpm --filter @dnd-map/shared run test        # 132 tests
pnpm --filter @dnd-map/server run test         # 216 tests
pnpm --filter @dnd-map/ui run test             # 201 tests
pnpm --filter @dnd-map/world-ops-agent run test # 46 tests
```

**Expected:** 595 tests, 0 failures.

## 3. Start MCP Server (standalone)

```bash
pnpm --filter @dnd-map/server run dev
```

**Expected output:**
```
[mcp-map] listening on ws://localhost:9090
[mcp-map] grid 20x15x4
```

## 4. Start UI (standalone)

```bash
pnpm --filter @dnd-map/ui run dev
```

**Expected:** Vite dev server at `http://localhost:5173`. Open browser — should render 3D grid canvas without console errors.

## 5. Start UI + Server Together

```bash
pnpm dev
```

**Expected:** Both server and UI start via `concurrently`. Browser at `http://localhost:5173` should:
- Show "Connected" status
- Render grid with no tokens
- Command bar accepts `/spawn Orc #e74c3c`

## 6. Start Agent + Server

Terminal 1:
```bash
pnpm --filter @dnd-map/server run dev
```

Terminal 2:
```bash
pnpm --filter @dnd-map/world-ops-agent run dev
```

**Expected agent output:**
```
{"level":"info","msg":"MCP client connected"}
{"level":"info","msg":"HTTP server listening","port":3001}
```

Verify health:
```bash
curl http://localhost:3001/health
# {"status":"ok"}
```

## 7. Smoke Tests

### Effects smoke (requires running MCP server on port 9090):
```bash
pnpm --filter @dnd-map/server run dev &
sleep 2
npx tsx scripts/smoke_effects.ts
```

### Agent smoke (requires running MCP server + agent):
```bash
pnpm --filter @dnd-map/world-ops-agent run smoke
```

## 8. Security Checks (manual)

```bash
# No external image assets
find . -type f \( -name "*.png" -o -name "*.jpg" -o -name "*.gif" -o -name "*.svg" \) ! -path "*/node_modules/*" ! -path "*/.git/*"
# Expected: empty

# No eval/innerHTML
grep -rn "eval\|innerHTML" --include="*.ts" --include="*.tsx" ui/src/ shared/src/ mcp-map-server/src/
# Expected: empty

# No fetch from UI
grep -rn "fetch\|XMLHttpRequest" --include="*.ts" --include="*.tsx" ui/src/ | grep -v test | grep -v mock
# Expected: empty
```

## 9. Full Audit Script

```bash
bash scripts/audit.sh
```

Runs typecheck + all tests + security checks. Exits non-zero on any failure.

---

## Test File Locations

| Package | Test Files |
|---|---|
| shared | `src/protocol.test.ts`, `src/types.test.ts`, `src/mcp/protocol.test.ts` |
| server | `src/game-state.test.ts`, `src/handler.test.ts`, `src/scene-store.test.ts`, `src/server.test.ts`, `src/server-audit.test.ts`, `src/effects.test.ts`, `src/text-command.test.ts` |
| ui | `src/store/map-store.test.ts`, `src/store/map3dStore.test.ts`, `src/lib/mcpClient.test.ts`, `src/lib/fxCommandParser.test.ts`, `src/lib/keyboardMovement.test.ts`, `src/lib/mapCamera.test.ts`, `src/lib/tokenArt.test.ts` |
| agent | `src/tests/movePlanner.test.ts`, `src/tests/jobQueue.test.ts`, `src/tests/stateMirror.test.ts`, `src/tests/moveExecutor.test.ts`, `src/tests/integration.test.ts` |

## Ports Summary

| Service | Port | Protocol |
|---|---|---|
| MCP Map Server | 9090 | WebSocket |
| UI (Vite dev) | 5173 | HTTP |
| World Ops Agent | 3001 | HTTP |
