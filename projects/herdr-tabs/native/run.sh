#!/bin/bash
set -euo pipefail
# Copied to the private checkout so a normal launch never targets stable Herdr.
cd "$(dirname "$0")"
bin="$PWD/target/release/herdr-app"
[[ -x "$bin" ]] || { echo "Build the private release with cargo build --release --locked first." >&2; exit 1; }
unset HC_SOCKET HC_TERMINAL_ID HC_TERMINAL_SOCKET HC_SCOPE HERDR_SOCKET_PATH HERDR_CLIENT_SOCKET_PATH
export HC_SESSION=webkit-lab HERDR_APP_ID=local.herdr.webkit HERDR_APP_NO_UPDATE=1
root="$HOME/.local/share/herdr-webkit-lab"
export HERDR_APP_HOME="$root/app" XDG_STATE_HOME="$root/state" XDG_CONFIG_HOME="$root/config"
mkdir -p "$HERDR_APP_HOME" "$XDG_STATE_HOME" "$XDG_CONFIG_HOME"
exec "$bin" "$@"
