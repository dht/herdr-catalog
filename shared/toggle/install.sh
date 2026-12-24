#!/bin/sh
set -eu
cd "$(dirname "$0")"
label=dev.scratchpad.clay-toggle
domain="gui/$(id -u)"
bin="$HOME/Library/Application Support/Clay/ToggleHerdr"
plist="$HOME/Library/LaunchAgents/$label.plist"
if [ "${1:-}" = "--remove" ]; then
    launchctl bootout "$domain/$label" 2>/dev/null || true
    rm -f "$plist" "$bin"
    exit
fi
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
swiftc DoubleControl.swift Tests.swift -o "$temp/test"
"$temp/test"
swiftc -O DoubleControl.swift main.swift -o "$temp/ToggleHerdr"
plutil -create xml1 "$temp/agent.plist"
plutil -insert Label -string "$label" "$temp/agent.plist"
plutil -insert ProgramArguments -array "$temp/agent.plist"
plutil -insert ProgramArguments.0 -string "$bin" "$temp/agent.plist"
plutil -insert RunAtLoad -bool YES "$temp/agent.plist"
plutil -lint "$temp/agent.plist"
mkdir -p "$(dirname "$bin")" "$(dirname "$plist")"
install -m 755 "$temp/ToggleHerdr" "$bin"
install -m 644 "$temp/agent.plist" "$plist"
if launchctl print "$domain/$label" >/dev/null 2>&1; then
    launchctl bootout "$domain/$label"
fi
launchctl bootstrap "$domain" "$plist"
launchctl print "$domain/$label" | grep 'state = running'
