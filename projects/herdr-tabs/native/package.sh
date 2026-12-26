#!/bin/bash
# Package a previously built, private desktop checkout. No installation or launch.
set -euo pipefail
[[ $(uname -s) == Darwin ]] || { echo "Requires macOS." >&2; exit 1; }
base=$(cd "$(dirname "$0")" && pwd -P)
checkout=$(cd "${1:-$base/../../../herdr-app-webkit}" && pwd -P)
release="$checkout/target/release"
out="$base/dist/Herdr WebKit.app"
identifier=local.herdr.webkit
if [[ ! -x "$release/herdr-app" ]] || ! otool -L "$release/herdr-app" | grep -F 'WebKit.framework/' >/dev/null; then
  echo "Build the WebKit release in $checkout before packaging." >&2
  exit 1
fi
version=$(awk -F'"' '/^version = "/ {print $2; exit}' "$checkout/Cargo.toml")
[[ $version =~ ^[0-9]+[.][0-9]+[.][0-9]+$ ]] || { echo "Invalid app version." >&2; exit 1; }
[[ ! -L "$base/dist" && ! -L "$out" ]] || { echo "Refusing a redirected bundle path." >&2; exit 1; }
mkdir -p "$base/dist"
if [[ -e "$out" ]]; then
  existing=$(plutil -extract CFBundleIdentifier raw "$out/Contents/Info.plist")
  [[ $existing == "$identifier" ]] || { echo "A different app owns $out." >&2; exit 1; }
fi

stage=$(mktemp -d "$base/dist/.package.XXXXXX")
trap 'if [[ -d "$stage/old.app" && ! -e "$out" ]]; then mv "$stage/old.app" "$out"; fi; rm -rf "$stage"' EXIT
app="$stage/Herdr WebKit.app"
bin="$app/Contents/MacOS"
assets="$app/Contents/Resources"
mkdir -p "$bin" "$assets"
cp "$release/herdr-app" "$bin/herdr-app"
cp "$base/icon/Clay.icns" "$checkout/LICENSE" "$checkout/THIRD-PARTY-NOTICES" "$assets/"
for helper in godot.py unity.py; do
  cp "$release/$helper" "$assets/$helper"
  ln -s "../Resources/$helper" "$bin/$helper"
  cmp "$release/$helper" "$bin/$helper"
done
# Stamp the process at launch so a pending app replacement cannot change the
# version shown in the running sidebar when its UI reloads.
host_build=$(shasum -a 256 "$bin/herdr-app" | cut -c 1-6)
[[ $host_build =~ ^[0-9a-f]{6}$ ]]
# A native entry point lets Launch Services and direct invocations use exactly
# the same isolated session as run.sh, including its socket-variable cleanup.
sed -e "s/^export HC_SESSION=/export HERDR_WEBKIT_BUILD=$host_build HC_SESSION=/" \
  -e 's|^bin="[$]PWD/target/release/herdr-app"$|bin="$PWD/../MacOS/herdr-app"|' \
  -e '/^exec /i\
cd "$HOME"
' "$base/run.sh" > "$assets/run-webkit"
grep -Fxq 'bin="$PWD/../MacOS/herdr-app"' "$assets/run-webkit"
grep -Fq 'HERDR_APP_NO_UPDATE=1' "$assets/run-webkit"
grep -Fq "export HERDR_WEBKIT_BUILD=$host_build " "$assets/run-webkit"
bash -n "$assets/run-webkit"
chmod 755 "$assets/run-webkit" "$bin/herdr-app"
clang -O2 -Wall -Werror -x c - -o "$bin/Herdr WebKit" <<'C'
#include <err.h>
#include <libgen.h>
#include <limits.h>
#include <mach-o/dyld.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

int main(int argc, char **argv) {
    char executable[PATH_MAX], launcher[PATH_MAX];
    uint32_t size = sizeof executable;
    if (_NSGetExecutablePath(executable, &size) != 0) errx(1, "Executable path too long");
    int len = snprintf(launcher, sizeof launcher, "%s/../Resources/run-webkit", dirname(executable));
    if (len < 0 || len >= sizeof launcher) errx(1, "Launcher path too long");
    unsetenv("BASH_ENV");
    unsetenv("HERDR_RELEASES_URL");
    unsetenv("HERDR_APP_UPDATE_EXPECTED");
    argv[0] = launcher;
    execv(launcher, argv);
    err(1, "Unable to start Herdr WebKit");
}
C

cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>Herdr WebKit</string>
  <key>CFBundleIdentifier</key><string>$identifier</string>
  <key>CFBundleName</key><string>Herdr WebKit</string>
  <key>CFBundleDisplayName</key><string>Herdr WebKit</string>
  <key>CFBundleIconFile</key><string>Clay</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$version</string>
  <key>NSPrincipalClass</key><string>NSApplication</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>NSMicrophoneUsageDescription</key><string>Terminal programs running in Herdr WebKit can use the microphone for voice input.</string>
  <key>NSCameraUsageDescription</key><string>Terminal programs running in Herdr WebKit can use the camera.</string>
  <key>NSAppleEventsUsageDescription</key><string>Terminal programs running in Herdr WebKit can control other apps using AppleScript.</string>
  <key>LSEnvironment</key><dict/>
</dict></plist>
PLIST
/usr/bin/plutil -insert LSEnvironment.PATH -string "$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin" "$app/Contents/Info.plist"
plutil -lint "$app/Contents/Info.plist"
codesign --force --sign - --identifier "$identifier.client" "$bin/herdr-app"
codesign --force --sign - "$app"
codesign --verify --strict --deep --verbose=2 "$app"
[[ -x "$bin/Herdr WebKit" && -x "$bin/herdr-app" ]]
if [[ -e "$out" ]]; then mv "$out" "$stage/old.app"; fi
mv "$app" "$out"
echo "Packaged $out"
"$base/login.sh"
