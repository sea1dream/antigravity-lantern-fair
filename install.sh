#!/usr/bin/env sh
# 上元灯市 (Antigravity Lantern Fair) — Plugin + Sidecar Installer (Zero Dependencies)
# Remote: curl -fsSL https://raw.githubusercontent.com/sea1dream/antigravity-lantern-fair/main/install.sh | sh
# Local:
#   sh ./install.sh                        # Install as Antigravity Plugin + Sidecar & start now
#   sh ./install.sh --uninstall            # Stop daemon, restore native UI, remove plugin dir
#   sh ./install.sh --uninstall --purge-data
#   sh ./install.sh --status               # Inspect plugin, CDP port, daemon & telemetry status
#   sh ./install.sh --once                 # One-shot inject without installing plugin
set -eu

REPO_TAR_URL="https://github.com/sea1dream/antigravity-lantern-fair/archive/refs/heads/main.tar.gz"

is_valid_node() {
  [ -x "$1" ] || return 1
  ok=$("$1" -p "const [maj,min]=process.versions.node.split('.').map(Number); maj>22||(maj===22&&min>=13)" 2>/dev/null || true)
  [ "$ok" = "true" ]
}

find_node_runtime() {
  if command -v node >/dev/null 2>&1; then
    candidate=$(command -v node)
    if is_valid_node "$candidate"; then
      printf '%s\n' "$candidate"
      return 0
    fi
  fi
  case "$(uname -s)" in
    Darwin)
      embedded="${ANTIGRAVITY_USER_DATA_DIR:-$HOME/Library/Application Support/Antigravity}/bin/agy-node"
      ;;
    *)
      embedded="${ANTIGRAVITY_USER_DATA_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/Antigravity}/bin/agy-node"
      ;;
  esac
  if is_valid_node "$embedded"; then
    printf '%s\n' "$embedded"
    return 0
  fi
  return 1
}

RUNTIME=$(find_node_runtime || true)
if [ -z "$RUNTIME" ]; then
  printf '%s\n' "[lantern-fair] Node.js >= 22.13 or Antigravity bundled agy-node not found. Please install Node.js 22.13+ or launch Antigravity first." >&2
  exit 1
fi

SCRIPT_DIR=""
if [ -n "${0-}" ] && [ -f "$0" ]; then
  SCRIPT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
fi

TMP_DIR=""
cleanup() {
  if [ -n "$TMP_DIR" ] && [ -d "$TMP_DIR" ]; then
    rm -rf "$TMP_DIR"
  fi
}
trap cleanup EXIT

ROOT_DIR="$SCRIPT_DIR"
if [ -z "$ROOT_DIR" ] || [ ! -f "$ROOT_DIR/src/install-plugin.mjs" ]; then
  TMP_DIR=$(mktemp -d)
  printf '%s\n' "[lantern-fair] Downloading latest archive from GitHub..."
  curl -fsSL "$REPO_TAR_URL" | tar -xz -C "$TMP_DIR"
  ROOT_DIR=$(find "$TMP_DIR" -mindepth 1 -maxdepth 1 -type d | head -n 1)
  if [ -z "$ROOT_DIR" ] || [ ! -f "$ROOT_DIR/src/install-plugin.mjs" ]; then
    printf '%s\n' "[lantern-fair] Failed to extract repository archive." >&2
    exit 1
  fi
fi

case "${1:-install}" in
  --uninstall|uninstall)
    shift || true
    "$RUNTIME" "$ROOT_DIR/src/install-plugin.mjs" --uninstall "$@"
    ;;
  --status|status)
    "$RUNTIME" "$ROOT_DIR/src/install-plugin.mjs" --status
    ;;
  --once|once)
    "$RUNTIME" "$ROOT_DIR/src/inject.mjs"
    ;;
  --help|-h)
    "$RUNTIME" "$ROOT_DIR/src/install-plugin.mjs" --help
    ;;
  *)
    "$RUNTIME" "$ROOT_DIR/src/install-plugin.mjs" --install "$@"
    ;;
esac
