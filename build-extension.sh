#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: ./build-extension.sh [target]

Targets:
  all           Build Chrome, Firefox, and Safari bundles and package zips (default)
  chrome        Build Chrome extension into dist-ext/chrome/
  firefox       Build Firefox extension into dist-ext/firefox/
  safari        Build Safari extension into dist-ext/safari/
  safari-xcode  Build Safari bundle and generate Xcode wrapper project in safari/
  -h, --help    Show this help message
EOF
}

if [[ $# -gt 1 ]]; then
  echo "Error: Expected at most 1 argument." >&2
  usage >&2
  exit 1
fi

TARGET="${1:-all}"

case "$TARGET" in
  -h|--help)
    usage
    exit 0
    ;;
  all|chrome|firefox|safari|safari-xcode)
    ;;
  *)
    echo "Error: Unknown target '$TARGET'." >&2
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

case "$TARGET" in
  all)
    npm run build:ext
    npm run ext:package
    ;;
  chrome)
    npm run build:ext:chrome
    ;;
  firefox)
    npm run build:ext:firefox
    ;;
  safari)
    npm run build:ext:safari
    ;;
  safari-xcode)
    npm run ext:safari:xcode
    ;;
esac
