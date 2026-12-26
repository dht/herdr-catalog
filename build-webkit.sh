#!/bin/bash
# Build and install only the custom macOS client. No app or terminal is stopped.
set -euo pipefail
cd "$(dirname "$0")"
root=$(pwd -P)
native="$root/projects/herdr-tabs/native"
checkout="$root/herdr-app-webkit"
export PATH="$HOME/.cargo/bin:/opt/homebrew/opt/rustup/bin:/opt/homebrew/opt/zig@0.16/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
mode=${1:-all}
if [[ $# -gt 1 ]]; then echo "Expected one option at most." >&2; exit 2; fi
case "$mode" in
  --help|-h)
    echo "Usage: ./build-webkit.sh [--build-only | --install-only | --ui-only | --watch | --check]"
    echo "Default: build, sign, verify, back up and install Herdr WebKit in ~/Applications, then refresh its Clay profile."
    exit 0 ;;
  --watch) exec node "$root/scripts/watch-webkit.mjs" ;;
  --check) exec /usr/bin/python3 -IB "$native/deploy_webkit.py" --check ;;
  --ui-only) exec /usr/bin/python3 -IB "$native/webkit_profile.py" --apply ;;
  --install-only|--build-only|all) ;;
  *) echo "Unknown option. Use --help." >&2; exit 2 ;;
esac
[[ $(uname -s) == Darwin ]] || { echo "macOS required." >&2; exit 1; }
if [[ $mode != --install-only ]]; then
  if [[ ! -e "$checkout" ]]; then
    "$native/build.sh" "$checkout"
  else
    (
      cd "$checkout"
      [[ ! -L "$checkout" && "$(git rev-parse HEAD)" == 3178841720b12451d9a09e21ec2a09a6b5279776 ]] ||
        { echo "Unexpected WebKit checkout. No changes made." >&2; exit 1; }
      if ! git apply --reverse --check "$native/host.patch"; then
        echo "The native checkout and host.patch differ. Reconcile them before packaging." >&2
        exit 1
      fi
      # Avoid rebuilding when inputs have not changed. Preserve local edits on conflict.
      sync_source() {
        local src="$native/$1" dest="$2" prior="$3"
        if cmp -s "$src" "$dest"; then return; fi
        if [[ -L "$dest" || ( -f "$dest" && "$(shasum -a 256 "$dest" | cut -d' ' -f1)" != "$prior" ) ]]; then
          echo "Review local changes in $dest before updating it from $src" >&2; exit 1
        fi
        cp "$src" "$dest"
      }
      for pair in WebPane.m:src/WebPane.m web.rs:src/window/web.rs run.sh:run-webkit; do
        input=${pair%%:*}
        saved="target/catalog-$input.sha256"
        prior=$(cat "$saved" 2>/dev/null || true)
        sync_source "$input" "${pair#*:}" "$prior"
        shasum -a 256 "$native/$input" | cut -d' ' -f1 > "$saved"
      done
      unset HC_SOCKET HC_TERMINAL_ID HC_TERMINAL_SOCKET HC_SCOPE HERDR_SOCKET_PATH HERDR_CLIENT_SOCKET_PATH
      export HC_SESSION=test-webkit HERDR_APP_HOME="$checkout/target/test-home" HERDR_APP_NO_UPDATE=1
      export XDG_STATE_HOME="$checkout/target/test-state" XDG_CONFIG_HOME="$checkout/target/test-config"
      export CARGO_TARGET_DIR="$checkout/target" HERDR_APP_ID=local.herdr.webkit HERDR_APP_NO_SOUND=1
      cargo build --release --locked
      cp "$native/godot.py" "$native/unity.py" target/release/
    )
    "$native/package.sh" "$checkout"
  fi
  if [[ $mode == --build-only ]]; then exit 0; fi
fi
exec /usr/bin/python3 -IB "$native/deploy_webkit.py"
