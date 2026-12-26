#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
app="dist/WebKit Pane Preview.app"
mkdir -p "$app/Contents/MacOS"
mkdir -p "$app/Contents/Resources"
cp godot.py unity.py "$app/Contents/Resources/"
ln -sf ../Resources/unity.py "$app/Contents/MacOS/unity.py"
ln -sf ../Resources/godot.py "$app/Contents/MacOS/godot.py"
clang -fobjc-arc -Wall -Werror -framework AppKit -framework WebKit test.m -o dist/policy-test
dist/policy-test
clang -O2 -fobjc-arc -Wall -Werror -framework AppKit -framework WebKit Preview.m WebPane.m -o "$app/Contents/MacOS/Preview"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Preview</string>
<key>CFBundleIdentifier</key><string>local.herdr.WebPanePreview</string>
<key>CFBundleName</key><string>WebKit Pane Preview</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
plutil -insert LSEnvironment -xml '<dict/>' "$app/Contents/Info.plist"
plutil -insert LSEnvironment.HERDR_APP_HOME -string "$HOME/.local/share/herdr-webkit-lab/app" "$app/Contents/Info.plist"
plutil -lint "$app/Contents/Info.plist"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
