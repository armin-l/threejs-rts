#!/usr/bin/env bash
# ============================================================
# threejs-rts — one-command launcher
# Installs dependencies if needed, then starts the Vite dev
# server. Run from anywhere; paths resolve to the repo root.
#
#   ./start.sh            install-if-needed + npm run dev
#   ./start.sh --check    print what it would do, do not start
# ============================================================
set -euo pipefail

# Resolve the repo root regardless of where the script is called from.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

CHECK=0
if [[ "${1:-}" == "--check" ]]; then
  CHECK=1
fi

# --- Preflight: Node must be present ---
if ! command -v node >/dev/null 2>&1; then
  echo "ERROR: Node.js is not installed or not on PATH." >&2
  echo "Install Node.js >= 18 (tested with v22.x) and retry." >&2
  exit 1
fi

NEEDS_INSTALL=0
if [[ ! -d node_modules ]]; then
  NEEDS_INSTALL=1
fi

if [[ "$CHECK" == "1" ]]; then
  echo "Repo root:    $ROOT"
  echo "Node:         $(node -v)"
  echo "npm:          $(npm -v)"
  echo "Install:      $([[ "$NEEDS_INSTALL" == "1" ]] && echo 'yes (node_modules missing)' || echo 'no (node_modules present)')"
  echo "Start:        npm run dev"
  exit 0
fi

if [[ "$NEEDS_INSTALL" == "1" ]]; then
  echo "Installing dependencies (npm install)..."
  npm install
fi

echo "Starting dev server (npm run dev)..."
exec npm run dev
