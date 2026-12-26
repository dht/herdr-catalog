# Clay Studio

A Godot 4.8 isometric office for three project teams. Drag to orbit, scroll to zoom, double-click to reset and click a worker to inspect its role and status. The FPS counter samples Godot once per second. Worker movement is illustrative.

Run `godot --path .` here to open the standalone 15-worker demo. To test and export with the matching Godot 4.8 templates installed, run these commands from this directory.

```sh
mkdir -p web
touch web/.gdignore
godot --headless --import
godot --headless --script smoke.gd
godot --headless --export-release Web web/index.html
```

Serve the ignored `web/` directory at `/engines/godot/` or run `python3 -m http.server 8078 --bind 127.0.0.1 --directory web` and open [the standalone demo](http://127.0.0.1:8078/). The single-threaded Web export requires WebGL 2.

When embedded, the scene reads `window.parent.clayCompany` twice per second from a same-origin host. Supply three `projects` strings, `workers` with `id`, `name`, `role`, zero-based `project` and `status`, a `selected` worker ID and optional `paused` flag. The scene shows up to 20 bots per team, prioritizing the selected worker, and displays full counts. It posts `{clayEngine: "godot", fps}` and `{clayEngine: "godot", worker: id}` messages to the same origin.
