#!/usr/bin/env bash
# Full audit script — runs typecheck, all tests, and security checks.
# Exits non-zero on ANY failure.

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
BOLD='\033[1m'
NC='\033[0m'

FAILED=0

run_step() {
  local label="$1"
  shift
  echo -e "\n${BOLD}=== ${label} ===${NC}"
  if "$@"; then
    echo -e "${GREEN}PASS${NC}: ${label}"
  else
    echo -e "${RED}FAIL${NC}: ${label}"
    FAILED=1
  fi
}

cd "$(dirname "$0")/.."

# -------------------------------------------------------------------------
# Typecheck
# -------------------------------------------------------------------------

run_step "typecheck: shared"           pnpm --filter @dnd-map/shared run typecheck
run_step "typecheck: server"           pnpm --filter @dnd-map/server run typecheck
run_step "typecheck: ui"               pnpm --filter @dnd-map/ui run typecheck
run_step "typecheck: world-ops-agent"  pnpm --filter @dnd-map/world-ops-agent run typecheck

# -------------------------------------------------------------------------
# Tests
# -------------------------------------------------------------------------

run_step "test: shared"           pnpm --filter @dnd-map/shared run test
run_step "test: server"           pnpm --filter @dnd-map/server run test
run_step "test: ui"               pnpm --filter @dnd-map/ui run test
run_step "test: world-ops-agent"  pnpm --filter @dnd-map/world-ops-agent run test

# -------------------------------------------------------------------------
# Security checks
# -------------------------------------------------------------------------

echo -e "\n${BOLD}=== security: no external image assets ===${NC}"
IMAGES=$(find . -type f \( -name "*.png" -o -name "*.jpg" -o -name "*.jpeg" -o -name "*.gif" -o -name "*.svg" -o -name "*.bmp" -o -name "*.webp" -o -name "*.ico" \) ! -path "*/node_modules/*" ! -path "*/.git/*" 2>/dev/null || true)
if [ -z "$IMAGES" ]; then
  echo -e "${GREEN}PASS${NC}: no external image assets"
else
  echo -e "${RED}FAIL${NC}: found external image assets:"
  echo "$IMAGES"
  FAILED=1
fi

echo -e "\n${BOLD}=== security: no eval/innerHTML ===${NC}"
INJECT=$(grep -rn "eval\b\|innerHTML\s*=" --include="*.ts" --include="*.tsx" ui/src/ shared/src/ mcp-map-server/src/ 2>/dev/null || true)
if [ -z "$INJECT" ]; then
  echo -e "${GREEN}PASS${NC}: no eval/innerHTML"
else
  echo -e "${RED}FAIL${NC}: found eval/innerHTML:"
  echo "$INJECT"
  FAILED=1
fi

echo -e "\n${BOLD}=== security: no fetch from UI source ===${NC}"
FETCH=$(grep -rn "fetch\|XMLHttpRequest" --include="*.ts" --include="*.tsx" ui/src/ 2>/dev/null | grep -v "test\." | grep -v "mock\." | grep -v "\.d\.ts" || true)
if [ -z "$FETCH" ]; then
  echo -e "${GREEN}PASS${NC}: no fetch from UI"
else
  echo -e "${RED}FAIL${NC}: found fetch in UI source:"
  echo "$FETCH"
  FAILED=1
fi

# -------------------------------------------------------------------------
# Summary
# -------------------------------------------------------------------------

echo ""
echo "=========================================="
if [ $FAILED -eq 0 ]; then
  echo -e "${GREEN}${BOLD}ALL CHECKS PASSED${NC}"
  exit 0
else
  echo -e "${RED}${BOLD}SOME CHECKS FAILED${NC}"
  exit 1
fi
