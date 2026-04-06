#!/usr/bin/env bash
# dev.sh — Start the full local development environment
#
# Services started:
#   - DynamoDB Local      http://localhost:8000
#   - DynamoDB Admin UI   http://localhost:8001
#   - Backend API         http://localhost:3001  (Express wrapping Lambda handlers)
#   - Frontend            http://localhost:5173  (Vite + proxy to backend)
#
# Environment config used:
#   backend/.env.local   → loaded by dotenv-cli
#   frontend/.env.local  → loaded by Vite (mode=local)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "═══════════════════════════════════════════════════"
echo "  Scheduler App — Local Dev"
echo "═══════════════════════════════════════════════════"

# ─── 1. Start DynamoDB Local ──────────────────────────────────────────────
echo "▶ Starting DynamoDB Local + Admin UI (Docker)..."
cd "${SCRIPT_DIR}"
docker compose up -d

echo "  Waiting for DynamoDB Local on :8000..."
until curl -sf http://localhost:8000 > /dev/null 2>&1; do sleep 1; done
echo "  ✓ DynamoDB Local ready"

# ─── 2. Install dependencies ──────────────────────────────────────────────
echo ""
echo "▶ Checking backend dependencies..."
cd "${SCRIPT_DIR}/backend"
[[ -d node_modules ]] || npm install

echo "▶ Checking frontend dependencies..."
cd "${SCRIPT_DIR}/frontend"
[[ -d node_modules ]] || npm install

# ─── 3. Seed DynamoDB tables ──────────────────────────────────────────────
echo ""
echo "▶ Creating tables and seeding data..."
cd "${SCRIPT_DIR}/backend"
npm run seed

# ─── 4. Start backend in background ──────────────────────────────────────
echo ""
echo "▶ Starting backend API on http://localhost:3001..."
cd "${SCRIPT_DIR}/backend"
npm run dev &
BACKEND_PID=$!

# Wait for backend
echo "  Waiting for backend on :3001..."
until curl -sf http://localhost:3001/schedulers > /dev/null 2>&1; do sleep 1; done
echo "  ✓ Backend ready (PID: ${BACKEND_PID})"

# ─── 5. Start frontend ────────────────────────────────────────────────────
echo ""
echo "▶ Starting frontend on http://localhost:5173..."
cd "${SCRIPT_DIR}/frontend"
npm run dev &
FRONTEND_PID=$!

# ─── Cleanup on exit ──────────────────────────────────────────────────────
trap '
  echo ""
  echo "Shutting down..."
  kill '"${BACKEND_PID}"' '"${FRONTEND_PID}"' 2>/dev/null || true
  cd '"${SCRIPT_DIR}"' && docker compose stop
  echo "Done."
' EXIT INT TERM

echo ""
echo "═══════════════════════════════════════════════════"
echo "  ✅ All services running!"
echo ""
echo "   Frontend:        http://localhost:5173"
echo "   Backend API:     http://localhost:3001"
echo "   DynamoDB Local:  http://localhost:8000"
echo "   DynamoDB Admin:  http://localhost:8001"
echo ""
echo "   Config: backend/.env.local + frontend/.env.local"
echo "   Press Ctrl+C to stop all services."
echo "═══════════════════════════════════════════════════"

wait
