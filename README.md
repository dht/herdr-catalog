# Herdr Catalog

This checkout can run Clay on another computer. It contains a layout, six reusable mods, two palettes, the local board and Inbox, and the optional browser scenes. Scratchpad remains the development checkout. Updating this catalog leaves the original files and existing Herdr links in place.

## Install Clay

Use a Herdr installation with the stock mods and assets. The layout started from Herdr 0.1.21. The checks here used Node 26, pnpm 10 and Python 3 on macOS. From the catalog root on the target computer, run

```sh
pnpm install --frozen-lockfile
pnpm prepare:clay
node scripts/install.mjs clay --dry-run
pnpm clay
```

The preparation step creates a local [example board](herdr/data/state.example.json) once. The installer checks every destination before linking the layout, mods, palettes and data into `~/.config/herdr-app`. Keep this checkout in place. When an existing install owns a destination, the installer stops. Leave a working Scratchpad installation alone. To inspect the links in isolation, use `HERDR_APP_HOME="$(mktemp -d)" node scripts/install.mjs clay`.

In Herdr press **⌘⇧P**, search for **Clay** and select **Layout: Clay**. Pick Dark 2026 or Slack Purple in the theme selector. The [activity guide](shared/mods/clay-agents/README.md) explains agent selection and the check box beside Meta and Life.

### Optional features

- Review [Clay keybindings](layouts/clay/shortcuts.json) first. With an existing Herdr keys.json, run `node scripts/shortcuts.mjs` to back it up and merge the Clay bindings. Codex and OMP need their respective CLIs. Codex shortcuts include the voice-only ElevenLabs settings.
- On macOS, clear any conflicting double-Control shortcut before running `shared/toggle/install.sh`.
- Run `pnpm dev` for the [gallery](http://localhost:5173/?view=scenes) and [Agent Studio](http://localhost:5173/?view=studio). Use one server at a time on localhost port 5173. Keep the server local. Orbit can start real read-only Codex jobs when requested.
- Agent Studio saves graphs in this browser. **Ask OpenAI** sends the current step and candidate labels for a suggested handoff. To enable it, put OPENAI_API_KEY in a private root `.env` with permissions 600. Keep the key server-side and omit any VITE_ prefix. Local graph editing works without a key.
- See the [board guide](herdr/data/README.md) and [Inbox guide](herdr/data/inbox/README.md). The model is provisional. Keep real data, local links, inbox records, built bundles and credentials private. Use separate checkouts for independent work and personal contexts.

## Reuse a mod

Start another layout in `layouts/<name>/` with a layout.json and a [manifest](layouts/clay/manifest.json). List the directory names from [shared/mods](shared/mods) and palette names from [shared/themes](shared/themes) that the layout uses. Set clayData to true if it uses the Clay board. Preview it with `node scripts/install.mjs <name> --dry-run`. Shared mods have one source in the catalog. Layout-specific controls and shortcuts live with their layout.

## Refresh copies from Scratchpad

Commit the intended source changes in Scratchpad. From this catalog run

```sh
python3 -B scripts/sync.py
python3 -B scripts/sync.py --write
python3 -B scripts/sync.py --check
git status --short
git diff
pnpm test
pnpm build
```

The default source is a sibling directory named scratchpad. Add `--from /path/to/scratchpad` to override it. The first command previews changes. The second copies files from the source HEAD and rewrites known paths for this layout. The third returns a nonzero exit code for drift. The script never deletes files, creates commits or publishes anything.

Review [sources.json](sources.json) to include new portable files. For a rename or removal, review the old destination manually. The exporter rejects source symlinks, redirected destinations, local conflicts, private state paths and common secret patterns. Review all changes including new files before committing or sharing. The [upstream notices](herdr/NOTICE.md) and [license](herdr/LICENSE) cover the corresponding upstream material.
