#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Error: Safari Web Extension Xcode project generation requires macOS." >&2
  exit 1
fi

if ! xcrun --find safari-web-extension-converter >/dev/null 2>&1; then
  echo "Error: xcrun safari-web-extension-converter not found. Install full Xcode from the App Store and select it via xcode-select." >&2
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOCAL_NODE_BIN="$ROOT_DIR/.tools/node/bin"

if [[ -d "$LOCAL_NODE_BIN" ]]; then
  export PATH="$LOCAL_NODE_BIN:$PATH"
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "Error: npm not found on PATH and $LOCAL_NODE_BIN does not exist." >&2
  exit 1
fi

cd "$ROOT_DIR"
npm run build:ext:safari

if [[ ! -f "$ROOT_DIR/dist-ext/safari/manifest.json" ]]; then
  echo "Error: dist-ext/safari/manifest.json was not generated." >&2
  exit 1
fi

BUNDLE_ID="${SAFARI_BUNDLE_ID:-com.seedvault.app}"

xcrun safari-web-extension-converter \
  "$ROOT_DIR/dist-ext/safari" \
  --project-location "$ROOT_DIR/safari" \
  --app-name "SeedVault" \
  --bundle-identifier "$BUNDLE_ID" \
  --copy-resources \
  --no-open \
  --force

echo "Generated Safari Xcode wrapper project at $ROOT_DIR/safari/SeedVault"
