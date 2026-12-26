#!/bin/bash
# Run only in a fresh destination. Never patch or install over a working app.
set -euo pipefail
base=$(cd "$(dirname "$0")" && pwd -P)
catalog=$(cd "$base/../../.." && pwd -P)
dest=${1:-"$catalog/herdr-app-webkit"}
rev=3178841720b12451d9a09e21ec2a09a6b5279776
[[ $(uname -s) == Darwin ]] || { echo "Needs macOS." >&2; exit 1; }
[[ ! -e "$dest" && ! -L "$dest" ]] || { echo "Choose an unused checkout path." >&2; exit 1; }
# Noninteractive shells may skip ~/.zshrc and omit Homebrew's keg-only tools.
if command -v brew >/dev/null; then
  prefix=$(brew --prefix)
  if [[ -x "$prefix/opt/zig@0.16/bin/zig" ]]; then
    export PATH="$prefix/opt/zig@0.16/bin:$PATH"
  fi
  if ! command -v cargo >/dev/null && [[ -x "$prefix/opt/rustup/bin/cargo" ]]; then
    export PATH="$prefix/opt/rustup/bin:$PATH"
  fi
fi
missing=()
for tool in git clang cargo rustc zig; do
  command -v "$tool" >/dev/null || missing+=("$tool")
done
if (( ${#missing[@]} )); then
  echo "Missing tools: ${missing[*]}. Use Rust 1.95.0, Zig 0.16.0. The full test suite also uses just and Bun." >&2
  exit 1
fi
git clone --no-checkout https://github.com/herdrdev/herdr-app.git "$dest"
cd "$dest"
dest="$PWD"
git checkout --detach "$rev"
git submodule update --init --recursive
git apply --check "$base/host.patch"
git apply "$base/host.patch"
cp "$base/web.rs" src/window/web.rs
cp "$base/WebPane.m" src/WebPane.m
for mod in local-godot local-unity local-company local-gantt local-scenes local-webkit local-markdown; do
  mkdir "defaults/mods/$mod"
  cp "$catalog/shared/mods/$mod/"{main.js,mod.json} "defaults/mods/$mod/"
done
cp "$catalog/shared/mods/clay-tabs/markdown.js" defaults/mods/local-markdown/
cp "$base/run.sh" ./run-webkit
unset HC_SOCKET HC_TERMINAL_ID HC_TERMINAL_SOCKET HC_SCOPE
export HC_SESSION=test-webkit HERDR_APP_HOME="$dest/target/test-home" HERDR_APP_NO_UPDATE=1
export XDG_STATE_HOME="$dest/target/test-state" XDG_CONFIG_HOME="$dest/target/test-config"
export CARGO_TARGET_DIR="$dest/target" HERDR_APP_ID=local.herdr.webkit HERDR_APP_NO_SOUND=1
cargo build --release --locked
cp "$base/godot.py" "$base/unity.py" target/release/
"$base/package.sh" "$dest"
if command -v just >/dev/null && command -v bun >/dev/null; then
  just test
else
  echo "Bun or just unavailable. Running the Rust suite only." >&2
  cargo test --locked -p herdr-app -p herdr-shell
fi
echo "Built the separate client. Launch with $dest/run-webkit"
