#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: ./test.sh [--watch] [vitest-args...]

Options:
  (no args)    Run full Vitest test suite once (default)
  --watch      Run Vitest in watch mode
  -h, --help   Show this help message
EOF
}

MODE="run"

case "${1:-}" in
  -h|--help)
    usage
    exit 0
    ;;
  --watch)
    MODE="watch"
    shift
    if [[ "${1:-}" == "--" ]]; then
      shift
    fi
    ;;
  --)
    shift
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

if [[ "$MODE" == "watch" ]]; then
  if [[ $# -gt 0 ]]; then
    exec npm run test:watch -- "$@"
  fi
  exec npm run test:watch
fi

if [[ $# -gt 0 ]]; then
  exec npm test -- "$@"
fi

exec npm test
