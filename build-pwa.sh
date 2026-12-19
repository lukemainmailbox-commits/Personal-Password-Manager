#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: ./build-pwa.sh [--serve]

Options:
  (no args)    Build production offline PWA bundle into dist/ (default)
  --serve      Build and serve locally on http://localhost:4173 for offline PWA install/updates
  -h, --help   Show this help message
EOF
}

if [[ $# -gt 1 ]]; then
  echo "Error: Expected at most 1 argument." >&2
  usage >&2
  exit 1
fi

MODE="${1:-build}"

case "$MODE" in
  -h|--help)
    usage
    exit 0
    ;;
  build|--serve)
    ;;
  *)
    echo "Error: Unknown option '$MODE'." >&2
    usage >&2
    exit 1
    ;;
esac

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

if [[ "$MODE" == "--serve" ]]; then
  exec npm run pwa
fi

npm run build
