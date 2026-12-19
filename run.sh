#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOCAL_NODE_BIN="$ROOT_DIR/.tools/node/bin"

if [[ -d "$LOCAL_NODE_BIN" ]]; then
  export PATH="$LOCAL_NODE_BIN:$PATH"
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "Error: npm not found on PATH and $LOCAL_NODE_BIN does not exist." >&2
  exit 1
fi

cd "$ROOT_DIR"

if [[ ! -d "$ROOT_DIR/node_modules" ]]; then
  npm ci
fi

if [[ "${1:-}" == "--pwa" ]]; then
  shift
  exec npm run pwa -- "$@"
fi

exec npm run dev -- "$@"
