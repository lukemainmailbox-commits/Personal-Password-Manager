#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: ./build.sh [target] [options]

Targets:
  all                 Build PWA and all browser extensions (default)
  pwa [--serve]       Run build-pwa.sh (build PWA, or build and serve locally)
  extension [target]  Run build-extension.sh (all|chrome|firefox|safari|safari-xcode)
  -h, --help          Show this help message
EOF
}

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PWA_SCRIPT="$ROOT_DIR/build-pwa.sh"
EXT_SCRIPT="$ROOT_DIR/build-extension.sh"

require_script() {
  local script="$1"
  if [[ ! -f "$script" ]]; then
    echo "Error: Required build script not found: $script" >&2
    exit 1
  fi
}

TARGET="${1:-all}"
if [[ $# -gt 0 ]]; then
  shift
fi

case "$TARGET" in
  -h|--help)
    if [[ $# -gt 0 ]]; then
      echo "Error: Option '$TARGET' does not accept additional arguments." >&2
      usage >&2
      exit 1
    fi
    usage
    exit 0
    ;;
  all)
    if [[ $# -gt 0 ]]; then
      echo "Error: Target 'all' does not accept additional arguments." >&2
      usage >&2
      exit 1
    fi
    require_script "$PWA_SCRIPT"
    require_script "$EXT_SCRIPT"
    bash "$PWA_SCRIPT"
    bash "$EXT_SCRIPT"
    ;;
  pwa)
    require_script "$PWA_SCRIPT"
    if [[ $# -gt 0 ]]; then
      exec bash "$PWA_SCRIPT" "$@"
    fi
    exec bash "$PWA_SCRIPT"
    ;;
  extension|ext)
    require_script "$EXT_SCRIPT"
    if [[ $# -gt 0 ]]; then
      exec bash "$EXT_SCRIPT" "$@"
    fi
    exec bash "$EXT_SCRIPT"
    ;;
  *)
    echo "Error: Unknown target '$TARGET'." >&2
    usage >&2
    exit 1
    ;;
esac
