---
name: clay-diagnostics
description: Diagnose missing tabs, child agents, live ticket links or stale mod renders in the Clay layout for Herdr. Use when the sidebar, Goals and the running sessions disagree or after a Clay mod change.
---

## Locate the mismatch

Work in the requested Scratchpad checkout. Consult `herdr-app --skill` for the window, `hc --skill` for Core and `AGENTS.md` under the active Herdr app home for the installed mod API. Check `HERDR_APP_HOME` before assuming `~/.config/herdr-app`.

Start read-only. Compare `herdr-app status` and `herdr-app ls` with `hc ls --json` as needed. Extract only relevant metadata locally. Avoid raw dumps, prompts, command arguments, terminal screens and private identifiers in reports. A denied socket or unavailable checker leaves live behavior unverified. Preserve sessions and drafts. Do not restart Core, move tabs, send input or close panes to diagnose visibility.

- **Missing tab.** Match the machine, actual space, tab and pane before checking Clay's display group. Compare `clay-spaces/spaces.js` and `clay-tabs/main.js` under `shared/mods/`. Meta can include selected agent tabs from another local space through shared `clay.work`. Other tabs remain in their source space. Check folded branches, sidebar width and selected space before changing grouping.
- **Missing child.** Trace the live terminal's parent chain in `clay-agents/model.js`. Unassigned children inherit their nearest assigned parent's space. Codex-internal children and commands share their owner terminal. Check counts locally with the pipeline below. An empty result can also reflect missing metadata. Internal IDs never identify Core terminals. Clicks should open their real owner.
- **Missing live goal link.** Run `pnpm clay:data check`. Follow the existing ticket through its effort to the goal in `herdr/data/state.json`. A terminal's explicit `clay.ticket` label takes precedence. The fallback is the ignored `herdr/data/workspace.local.json` file's `links` array with `address`, `created_ms` and `ticket`. Verify both identity fields against the current live terminal to avoid stale associations. Keep changes local unless the user requests otherwise. An expanded and a collapsed goal should each show a linked session once.

```sh
/usr/bin/python3 -B shared/mods/clay-agents/activity.py |
  python3 -c 'import collections,json,sys; print(collections.Counter((row["kind"], row["status"]) for row in json.load(sys.stdin)))'
```

## Verify an authorized fix

Run the affected tests from the checkout root. For example, use `node --test tests/agents.test.mjs tests/board.test.mjs` and `python3 -B -m unittest discover -s shared/mods/clay-agents`. With generated declarations present, run `projects/scene/node_modules/.bin/tsc -p shared/mods/<mod>/jsconfig.json --noEmit` using the actual mod name.

Run `herdr-app check "$PWD/shared/mods/<mod>"` for each changed mod. If a linked mod stays stale on macOS, verify its symlink resolves to this checkout before using `touch -h` on the link. Inspect app status and relevant error files. Verify the affected view in the running app when available. Report model tests, native checks and observed behavior separately.
