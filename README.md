# Herdr Catalog

Target the custom **Herdr WebKit** client. Put desktop edits in [WebKit mods](webkit/mods/) and the [WebKit layout](layouts/clay/webkit.json). The stock desktop follows links into the shared baseline. Scratchpad uses relative links to these files and keeps its own board, Inbox and scene experiments. This repository can also run independently with its example board.

| Component | Source |
| --- | --- |
| Archived standard layout | [Layout](layouts/clay/layout.json), [manifest](layouts/clay/manifest.json), [shortcuts](layouts/clay/shortcuts.json) and [themes](shared/themes/) |
| WebKit edition | [Layout](layouts/clay/webkit.json) enables native tabs and Command Center. The [profile installer](projects/herdr-tabs/native/clay.py) keeps machine state local. |
| Desktop mods | [Seven Clay mods and eight local pane mods](shared/mods/). The local mods require the native client. |
| Tab tools and desktop build | [Markdown, Web, WebKit, Godot and Unity](projects/herdr-tabs/README.md) |
| Scene versions | [Gallery, Balance v1 and three Company renderers](projects/scene/README.md) |

## Run Clay

Use **Command Center** for [Active Sites, Gantt and the graphs](projects/scene/README.md). To create an epic through the orchestrator, use the [site commands and milestone guide](projects/scene/COMPANY-SQLITE.md#active-sites-and-the-orchestrator). Run `pnpm settings dump` to inspect [PA voice and workspace provider settings](SETTINGS.md) in a private JSON snapshot.

## WebKit desktop build

On macOS, run `projects/herdr-tabs/native/build.sh` once in a fresh checkout. It creates the ignored `herdr-app-webkit/` directory at the pinned upstream revision, applies [the desktop patch](projects/herdr-tabs/native/host.patch), and builds the native host. Install the Catalog mods separately with the [profile installer](projects/herdr-tabs/native/clay.py). For an existing WebKit profile run `python3 -B projects/herdr-tabs/native/clay.py --panes-only` before the first launch after upgrading. Make changes in the catalog and keep the build directory local. Use `./herdr-app-webkit/run-webkit` to launch that build with its isolated profile. Use `./herdr-app-webkit/run-webkit --version` to check it without opening a window. See the [build guide](projects/herdr-tabs/README.md) for tool requirements and packaging.

## Build and install the custom client

On this Mac, run `./build-webkit.sh` from the catalog or its parent projects folder. It builds the pinned checkout, signs and verifies the custom package, backs up the previous app, and updates `~/Applications/Herdr WebKit.app` and its separate Clay profile. Existing terminals stay open. Reopen the app from Applications to load a new host.

| Command | Action |
| --- | --- |
| `./build-webkit.sh --check` | Compare the signed package and the managed UI files with the installed version. Pending changes return a nonzero exit code. |
| `./build-webkit.sh --build-only` | Compile and package without installing. |
| `./build-webkit.sh --install-only` | Install the local signed package and current catalog UI without compiling. |
| `./build-webkit.sh --watch` | Keep this command running during development. Saved mod and layout edits sync to the open WebKit profile after about one second. Control-C stops it. |
| `./build-webkit.sh --ui-only` | Refresh the WebKit UI alone. |

Run `pnpm install --frozen-lockfile` and `pnpm prepare:clay` when setting up a checkout. For a new profile, follow the [first installation guide](projects/herdr-tabs/README.md#clay-in-the-private-profile). For development, copy the individual file from `shared/mods/<name>/` to `webkit/mods/<name>/` before editing. The WebKit file takes precedence. Leave the shared desktop files unchanged.

In Herdr WebKit press **⌘⇧P**, search for **Clay** and select **Layout: Clay**. Pick Dark 2026 or Slack Purple in the theme selector. The thin header above Orchestrator and Command Center shows the running host build and a UI fingerprint covering managed mods, scene sources and the server. Hover for full details on narrow sidebars. A UI update can change the fingerprint while the same host is running. Compare it with `./build-webkit.sh --check`. The checklist beside Command Center opens **Main TODO**, a read-only Todo+ view of the sibling Scratchpad checkout. It refreshes every 1.5 seconds, including after atomic file replacements. Use the agent refresh button to expand linked subagents. Finished children remain visible until you prune them. Restore brings them back.

Use **Main** for projects and tickets, and **Toolbox** for the skills and infrastructure that support them. Clay renames the existing local Life and Meta spaces in place when each destination is unambiguous. [Home agents appear in Toolbox](herdr/data/README.md#group-home-agents-under-toolbox). Press **⌘P** for ordinary Home shells.

The right sidebar shows **Agent library** in the local Command Center tab and **App library** elsewhere. Each has its own search and remembered list or three-column grid. Hover to reveal the arrows. Scroll over the flavor name to cycle methods, or use Shift and the wheel anywhere on the card. Scroll over the portrait to move through the list. All [18 illustrated portraits](webkit/portraits.md) are bundled locally.

**Agent library** has 11 purposes and 23 methods. For example, **Implement** offers Superpowers, Devin-style and Direct implementation. Drag the selected flavor to a site and confirm placement. Starting a job requires a separate confirmation. Devin-style is a method for the local worker. It does not connect a Devin account or change the read-only sandbox.

**App library** opens a new local WebKit tab for the selected mode. The seven apps cover writing posts, creating posters and patterns, adjusting and cropping images, synthesizing sound effects, designing spoken readings, generating silent video with Seedance, and assembling character sheets. For an existing signed package, run `./build-webkit.sh --install-only`, then fully quit and reopen Herdr WebKit from Applications. Verify with `./build-webkit.sh --check`. The UI watcher alone cannot upgrade a native host. The [local gallery](http://127.0.0.1:5186/studio/gallery) works independently of scene imports when the WebKit server is running. The App Library grid button clears its own search. In Command Center choose **All** or **Show all agents** to reset agent filters. Drag a card onto a workbench to review the assignment before confirming. Assigning a seat starts no job.

Select **Ask** on a paragraph or an app control. Type a change or focus the request field and use macOS Dictation. **Review request** shows the selected text or settings. **Send to OpenAI** uses the configured OpenAI API key and may incur charges. **Apply change** accepts the proposal. The assistant has no shell or publishing tools. The image editors work with local canvases. They send settings to the assistant, never reference files.

Voice design can preview a local system voice. The separate ElevenLabs action generates spoken text only and requires cost confirmation for each take. Seedance uses a separate Ark confirmation and a recoverable local receipt. Check existing receipts after a timeout before submitting again. Generated speech and video stay under Scratchpad’s `voice-and-audio-outputs/` and `visual-outputs/` respectively. Keep local provider keys private. No provider is required to open an editor.

See the [SQLite and live activity plan](projects/scene/COMMAND-CENTER-PLAN.md) for data ownership and the remaining work.

### Optional features

- Review [Clay keybindings](layouts/clay/shortcuts.json) first. With an existing Herdr keys.json, run `node scripts/shortcuts.mjs` to back it up and merge the Clay bindings. Codex and OMP need their respective CLIs. Codex shortcuts include the voice-only ElevenLabs settings.
- On macOS, clear any conflicting double-Control shortcut before running `shared/toggle/install.sh`.
- Run `pnpm dev` for the [gallery](http://localhost:5173/?view=scenes) and [Agent Studio](http://localhost:5173/?view=studio). Use one server at a time on localhost port 5173. Keep the server local. The optional Company dashboard can start read-only Codex jobs after confirmation.
- Agent Studio saves graphs in this browser. **Ask OpenAI** sends the current step and candidate labels for a suggested handoff. To enable it, put OPENAI_API_KEY in a private root `.env` with permissions 600. Keep the key server-side and omit any VITE_ prefix. Local graph editing works without a key.
- See the [board guide](herdr/data/README.md) and [Inbox guide](herdr/data/inbox/README.md). The model is provisional. Keep real data, local links, inbox records, built bundles and credentials private. Use separate checkouts for independent work and personal contexts.

## Reuse a mod

Start another layout in `layouts/<name>/` with a layout.json and a [manifest](layouts/clay/manifest.json). List the directory names from [shared/mods](shared/mods) and palette names from [shared/themes](shared/themes) that the layout uses. Set clayData to true if it uses the Clay board. Preview it with `HERDR_APP_HOME="$(mktemp -d)" node scripts/install.mjs <name> --dry-run`. Shared mods have one source in the catalog. Layout-specific controls and shortcuts live with their layout.

## Refresh supporting files from Scratchpad

The [import list](sources.json) covers shared data helpers, packages, tests and supporting tools. It excludes the catalog’s layouts, mods, themes, shortcuts and scene versions. Commit the intended supporting changes in Scratchpad. From this catalog run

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
