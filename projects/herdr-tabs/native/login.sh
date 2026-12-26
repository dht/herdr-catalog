#!/bin/bash
# Build a login item beside the private WebKit client. Registration is per user.
set -euo pipefail
cd "$(dirname "$0")"
app="dist/Herdr Scenes Login.app"
[[ -x "dist/Herdr WebKit.app/Contents/MacOS/Herdr WebKit" && ! -L dist && ! -L "$app" ]]
mkdir -p "$app/Contents/MacOS"
clang -O2 -Wall -Werror -fobjc-arc -framework AppKit Login.m -o "$app/Contents/MacOS/Login"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Herdr Scenes Login</string>
<key>CFBundleExecutable</key><string>Login</string>
<key>CFBundleIdentifier</key><string>local.herdr.webkit.scenes-login</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/>
</dict></plist>
PLIST
plutil -lint "$app/Contents/Info.plist"
codesign --force --sign - "$app"
codesign --verify --strict --deep "$app"
