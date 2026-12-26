#!/bin/sh
set -eu
cd "$(dirname "$0")"
editor="${UNITY_EDITOR:-/Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity}"
mkdir -p Logs
"$editor" -batchmode -nographics -quit -projectPath "$PWD" -buildTarget WebGL \
  -executeMethod CompanyBuild.Export -logFile "$PWD/Logs/Build.log"
test -s web/index.html
echo "Exported $PWD/web/index.html"
