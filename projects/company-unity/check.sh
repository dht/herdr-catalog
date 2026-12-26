#!/bin/sh
# Compile against the installed Unity assemblies without starting the editor.
set -eu
cd "$(dirname "$0")"
editor="${UNITY_EDITOR:-/Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity}"
scripting="$(dirname "$editor")/../Resources/Scripting"
mkdir -p Logs
set -- "-r:$scripting/Managed/UnityEditor.dll" "-r:$scripting/Managed/UnityEngine/UnityEngine.dll"
for assembly in CoreModule JSONSerializeModule PhysicsModule ScriptingModule; do
  set -- "$@" "-r:$scripting/Managed/UnityEngine/UnityEngine.$assembly.dll"
done
"$scripting"/MonoBleedingEdge/bin/mono "$scripting"/MonoBleedingEdge/lib/mono/4.5/csc.exe \
  -nologo -target:library -out:Logs/Company.dll "$@" \
  "-r:$scripting/MonoBleedingEdge/lib/mono/4.7.2-api/Facades/netstandard.dll" \
  Assets/Company.cs Assets/Editor/CompanyBuild.cs
node check-bridge.mjs
