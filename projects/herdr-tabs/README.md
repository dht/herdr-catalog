# Herdr tabs

## Native WebKit on macOS

[WebKit Pane Preview](native/dist/WebKit%20Pane%20Preview.app) runs the same Objective-C view that the desktop patch attaches to GPUI. It is an independent test window with no connection to Herdr or its terminals. Rebuild the preview and run the URL checks with `./native/preview.sh`. In a generic WebKit pane, use **⌘L** to enter a trusted local development address and press Return. For example, try `http://localhost:5173/?view=graph` while the Scratchpad scene server is running.

The address field accepts HTTP and HTTPS on localhost, 127.0.0.1 or IPv6 loopback. Each explicit load selects the allowed origin for subsequent navigation. The page has an ephemeral WebKit store and no script bridge to Herdr. Normal subresource and API requests still work. Use trusted apps only. Company, Scenes and Gantt fill the tab without browser controls. Use **⌘R** to reload.

### Separate desktop build

Run `./native/build.sh` on a network-connected Mac with the Apple command line tools, Rust 1.95.0, Zig 0.16.0 and Git. The full test suite also uses just and Bun. The script checks out [herdr-app at the pinned revision](https://github.com/herdrdev/herdr-app/tree/3178841720b12451d9a09e21ec2a09a6b5279776) with submodules into the catalog’s ignored `herdr-app-webkit/` directory. Pass an unused absolute path to choose a different destination. It checks the patch, adds the native pane host, then builds and tests a separate release. Upstream Herdr defaults remain bundled. Clay and the seven local pane mods live in Catalog. It skips installation and keeps the existing desktop CLI link.

The custom bundle uses [Clay.icns](native/icon/Clay.icns). After editing [Clay.svg](native/icon/Clay.svg), run `node native/icon/render.mjs` from this directory with workspace dependencies installed, then run `./native/package.sh` to refresh the icon in the signed app.

Open [Herdr WebKit.app](native/dist/Herdr%20WebKit.app) or launch with `~/projects/herdr-catalog/herdr-app-webkit/run-webkit`. The launcher sets a separate app home, config, state and core session and disables updates. Use the same launcher with `status` or `ls` to inspect this instance. Use only the custom client for Clay. Avoid launching the raw executable without isolation.

The WebKit launcher opens Active Sites once the local Clay workspace is ready. Use **Orchestrator** to return to the pinned session. Use **Command Center** or the building beside **New Web tab** to focus the city. The top-right controls switch between Active Sites, Gantt and the two graphs inside that tab. The command palette still opens generic WebKit, Markdown, Godot and Unity tabs. The Clay views use the catalog server at `127.0.0.1:5186`. The native host checks its control socket and starts the server in the background on demand. A generic WebKit tab still supports entering a trusted local address.

The palette also offers **New Godot tab**, **New Unity tab** and **New Markdown tab**. The native web view needs a single local pane. Switch tabs, open and close the palette, resize the window, move focus between the URL field and a terminal, then close the WebKit tab. Verify the terminal keeps its session and the hidden page receives no keys.

### Clay in the private profile

For a new Mac, keep the catalog and Scratchpad side by side. From the catalog root run `./build-webkit.sh --build-only` and launch the new WebKit app once to initialize its settings. Run `python3 -B projects/herdr-tabs/native/clay.py` followed by `./build-webkit.sh --install-only`. Choose **View → Layout → clay**. The installer uses the catalog layout, shortcuts and themes, keeps the native board and Inbox in Scratchpad, and leaves the WebKit registry, activity and panel sizes separate.

For the next release, run `./build-webkit.sh` from the catalog root. To update just the sidebars and other UI files, run `./build-webkit.sh --ui-only`. Existing files with unrecognized local edits need review. The installer prints backup locations and keeps current terminals running.

For a profile created with a previous build, run `python3 -B native/clay.py --panes-only` before first launch of the new build. This installs missing pane files and releases the old bundled entries from Herdr’s default-file tracker. It saves a backup of that tracker and preserves existing mods, layouts, keys and edits. This prevents Herdr from deleting unchanged pane files when retiring old defaults. Run it again after any rollback to a build with embedded pane mods.

The host resolves pane identifiers and draws WebKit or a local engine. The catalog supplies palette entries, placeholder views and the Markdown editor. Edit WebKit overrides under `webkit/mods/`. Run `pnpm clay` and then `pnpm clay:check` from the catalog to refresh and verify the private profile.

### Play a Unity Web build

Choose **New Unity tab** in the command palette, click **Open Build…**, and select a trusted Web export’s `index.html` beside its `Build` directory. **Play** serves the export on loopback until you stop it or close the tab. **Restart** reloads the game. The local test build, when present, is in `native/dist/Unity-Test/`. Its rotating cube displays its own frame counter.

### Read the FPS indicator

**Render FPS** counts rendered Three.js scene frames or reads engine measurements from Godot and Unity. The Godot monitor runs only in a temporary export. The Unity helper adds its meter to standard Unity templates in memory. A custom template can expose a numeric `window.__herdrGameFPS` value. **Web FPS** shows browser animation callbacks when no engine measurement is available, including on the gallery page. A game can render more slowly than the browser calls back.

The standalone preview’s **Preview** menu switches among WebKit, Godot, Unity, Company, Gantt and Scenes. Switching previews closes the previous test and its game server.

### Background startup on macOS

The private Clay profile links to [the catalog controller](../../herdr/data/company.py). Tabs start it on demand. Login startup is optional. In **System Settings → General → Login Items & Extensions → Open at Login**, add [Herdr Scenes Login.app](native/dist/Herdr%20Scenes%20Login.app) once per account. Keep it beside [Herdr WebKit.app](native/dist/Herdr%20WebKit.app). The helper starts the localhost server, launches the sibling build hidden if WebKit is not already open, then exits. Click the WebKit Dock icon to show the window. To check the service manually from Herdr Catalog, use `python3 -B herdr/data/company.py status`. Use `stop` after all jobs finish to stop it. Removing the login item disables future automatic starts.

### Play a Godot project

Choose **New Godot tab** → **Open Project…**, pick a trusted `project.godot` file, and click **Play**. The game runs in WebKit inside the tab. Click the game for keyboard focus. Use **Restart** to replay the current export or **Rebuild & Play** to pick up saved edits. **Stop** and closing the tab end the temporary local server. The app remembers the project only for the lifetime of that pane.

Use Godot 4 in Applications with its matching **Web Single-Threaded** export templates, macOS command line tools and a Web-compatible project. Install missing templates via **Editor → Manage Export Templates** in Godot. This is a single-threaded Web debug export for testing GDScript games with the Compatibility renderer. Native extensions, .NET, threaded projects and custom export presets are outside its scope.

Exporting can execute project code with your user permissions. The helper copies the project into a temporary directory, skips symlinks, hidden files except .gdignore, node_modules and export configuration, and creates its own preset there. It serves only generated index files on a random IPv4 loopback port under a random path. Rebuilding creates a new origin, so don't rely on in-game saves across builds.

Run `/usr/bin/python3 -B native/test_godot.py` for the isolated request and copy tests. To repackage an existing patched checkout after rebuilding the release, copy `native/godot.py` and `native/unity.py` beside the release executable and run `./native/package.sh`. The local app is ad-hoc signed for this Mac.

## Regular Clay desktop layout

Use the monitor button at the right of the tab bar for Web, or search for **New Markdown tab** and **New Web tab** in the command palette. The Markdown viewer uses the local file picker or a file drop. It shows one read-only snapshot with manual reload. It accepts UTF-8 files up to 1 MiB and 400,000 UTF-16 code units. Preview disables raw HTML, substitutes image markers and asks before opening web links. Selection and file choice are local to the current viewer.

The Web command runs a separate, temporary Chrome profile through the terminal. Open a fresh tab after changes. Click **New palette** to try JavaScript, or edit [demo.html](demo.html) and press Ctrl+R. Press Ctrl+L to enter a URL or return to `demo`. Ctrl+T toggles text, Ctrl+O opens the default browser and Ctrl+C exits. Sharp requests higher resolution. The counter measures frames sent to the terminal. Complex animations can stutter or go blank. Prefer the WebKit preview for local interactive work. Closing the tab stops its session. The launcher relies on the existing Clay mod symlink into Scratchpad.

## Terminal Herdr

The Rust terminal clone and desktop application are separate projects. After installing the terminal version, link this folder once and use its plugin commands with a live workspace.

```sh
herdr plugin link "$HOME/projects/herdr-catalog/projects/herdr-tabs"
herdr plugin pane open --plugin local.interface-tabs --entrypoint markdown
herdr plugin pane open --plugin local.interface-tabs --entrypoint web
```

The terminal reader uses a basic ANSI formatter and less. Browser graphics require a Kitty-compatible outer terminal. Both viewers can also be run from this directory with Node 26 and the workspace dependencies installed. The Web tab needs Google Chrome.

```sh
node markdown.mjs README.md
node web.mjs localhost:5173
node --test tabs.test.mjs ../../tests/agents-titles.test.mjs
```
