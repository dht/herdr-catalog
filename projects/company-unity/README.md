# Clay Company for Unity Web

This is a native Unity 6000.7.1f1 project. The editor build step creates a scene with three project desks. Active robot workers walk around the outside of each desk, other workers face the center, and a white disk marks the selection. A standalone run has ten example workers.

## Export

Use a licensed installation of Unity with Web Build Support. Close this project in the editor before running the batch build. On macOS the script defaults to the Unity Hub installation. Set `UNITY_EDITOR` to another editor executable if necessary.

```sh
cd projects/company-unity
./build.sh
```

Alternatively open the project, switch to Web in Build Profiles, and choose **Herdr → Build Company Web**. The menu regenerates `Assets/Clay.generated.unity`. Edit the scripts to change the scene. The uncompressed player goes to `web/index.html` and the batch log to `Logs/Build.log`. Use the catalog’s local server at `/engines/unity/index.html`. Keep the generated player out of Git.

## Host contract

The player reads `parent.clayCompany` in a same-origin iframe twice per second. It passes only the first 50 workers’ IDs, zero-based project indices and statuses plus the selected ID into Unity, and skips identical snapshots. The project colors are mint, amber and lavender. Once a second the template reads Unity’s own frame-rate metrics and sends `{clayEngine: "unity", fps}` to the same origin. Standalone playback shows the measurement locally.

## Checks

`./check.sh` compiles the scripts against the editor’s installed assemblies and exercises the template with a simulated Unity instance in Node. This check does not launch Unity. A full export requires local IPC for Unity Package Manager and licensing. After a successful build, verify the three desks, walking figures, changed selection and live FPS in the host.

An optional local `smoke/` directory can contain the previously exported rotating-cube test. It exercises Unity Web and engine FPS only. The company export is always kept separate in `web/`.
