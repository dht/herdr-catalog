# Clay state

[State](state.json) is a local copy of the [example board](state.example.json). Its planned work, progress, and session rows are illustrative. Only rows marked **Live** are linked to actual running terminals. [The JSON Schema](state.schema.json) is a versioned experiment. The [catalog guide](../../README.md) explains what is still undecided. Use a separate checkout and storage boundary per real context. Main and Toolbox are navigation choices within a checkout.

| Record | What changes it | Where to see it |
| --- | --- | --- |
| Epic, effort, ticket and session | Edit the JSON or patch a record by stable ID | Epics → effort → ticket → sessions |
| Sample attention | Edit an example request against an epic, effort or ticket in `state.json` | Inbox → Legacy samples (read-only, excluded from pending counts) |
| [Local Inbox](inbox/README.md) | Agents submit real requests. The operator confirms a reply. | Inbox above Main and Toolbox, or the [local form](http://localhost:5173/?view=inbox) |
| History | Record IDs added on each calendar date in ascending order | [Graph replay](http://localhost:5173/?view=graph) |
| Live terminal link | Set a local mapping or an explicit Herdr label | Click **Live** under the effort, even when the epic is collapsed |
| Local snapshot | Press **Refresh** to reread the JSON and save a timestamp and aggregate Herdr status counts | Git-ignored `status.local.json` in this directory |
| Reviewed reasoning | Keep notes, practices and decisions in Markdown | Your own private notes |

## Reply to local requests

The native Inbox reads pending requests every five seconds. Its left sidebar badge uses a count without loading message bodies. Click a message to inspect its sender, context, evidence and options. Selecting an option leaves the request pending until you press **Confirm reply**. For free text, type in the native editor, press **Review reply** (⌘ Enter), then **Confirm reply**. Enter adds a new line. The editor keeps each draft in memory until the request changes, closes or the tab is discarded. Metrics and bar charts render inline. All native decisions work without a browser or development server. The [standalone demo](http://localhost:5173/?view=openui) uses fictional inputs.

Requests and replies live in Git-ignored `inbox/records/`. The tracked ticket named `inbox` and the sample `attention[]` records are independent of this store. Local agents sharing this checkout can read these files. Keep sensitive contexts separate. See [the Inbox guide](inbox/README.md) for the CLI and request lifecycle.

An **!** badge indicates a failed count. Check the Clay symlink, installed dependencies and Node version. The Mac launcher uses Python 3 to find Node on PATH, then checks the default fnm and Homebrew locations. Run `/usr/bin/python3 -I -B ~/.config/herdr-app/clay-data/inbox/native.py count` to test the same path with a read-only command.

## Work from an agent or terminal

The board displays `goals[]` as **Epics**. Each effort’s `goal` field identifies its epic.

Run these from the repo root. The example changes a fictional ticket's next step.

```sh
pnpm clay:data check
pnpm clay:data update inbox '{"next":"Compare the two review policies."}'
diff -u herdr/data/state.example.json herdr/data/state.json
```

The update command patches one existing record. It validates the whole document, checks references and saves by atomic rename. A lock coordinates CLI writers. If another writer changed the file, reread it before retrying. An editor that ignores the lock can still race a save. Review the local diff and keep this file private. To add a new record, edit the array, give the item a unique ID and run the check. Add its ID to history for a dated appearance.

A ticket holds its acceptance check and next move even when a session ends. The progress fraction counts completed tickets equally. It estimates neither costs nor the likelihood of achieving the epic’s outcome. Attention is independent of terminal status. A finished command cannot resolve a decision.

Tickets can list ordered `phases` and the number of `completedPhases`. The next phase inherits an active or blocked ticket status. A done ticket completes all its phases.

## Group Home agents under Toolbox

**Main** opens the work you want to deliver. **Toolbox** opens the skills, workflows and infrastructure that support it. Clay reuses local Life and Meta spaces respectively, so the native picker can still show those names.

Open Toolbox once if it does not exist. Clay automatically groups agent tabs from a single unnamed local home space with a single local Toolbox in `~/projects`. Ordinary Home shells remain accessible through **⌘P**. No terminal moves or restarts.

If there are multiple matches, use `herdr-app ls` to identify the local source and destination. For a ticket link, match its terminal address to its `created_ms` in `hc ls --json`. Keep these values private. Edit the active profile’s `clay-data/workspace.local.json` and preserve existing settings. The following example uses invented values.

```json
{
  "toolbox": { "source": "example-home-id", "target": "example-toolbox-id" },
  "links": [
    { "address": "t23", "created_ms": 1700000000000, "ticket": "clay-ui" }
  ]
}
```

- **Grouping** shows Toolbox tabs first, then Home agent tabs. Selecting a grouped tab focuses its original session. Reordering and native shortcuts follow the underlying space. Select **Toolbox** before opening new tabs there.
- **Links.** A local link requires both an exact live terminal address and its creation time. Reusing an address later cannot revive the old link. In the example, **Epics → Clay ecosystem → Build the Clay ecosystem** shows a live row for the ticket `clay-ui`. Hover to check the ticket and click to focus or peek. No titles are used to infer relationships.
- **Settings** reload every five seconds. Set `"toolbox": false` to disable grouping. Remove both `toolbox` and the legacy `meta` key to restore automatic detection. Ticket links are independent. Clay keeps the last readable settings during malformed edits.

An explicit `clay.ticket` label takes precedence over a file link. For a temporary link, identify a terminal with `herdr-app ls` and use `hc label <address> clay.ticket=inbox` with its actual address. Clear it with `hc label <address> clay.ticket=`. Use only labels from the same data context. This link does not rewrite Git records.

## Refresh behavior

Herdr reads the board every two seconds while visible and retains the last readable version when parsing or linking fails. The CLI performs full schema validation. The graph imports the same JSON through Vite in development. A production build contains the JSON as it existed at build time. Keep the example safe to publish. The history slider shows when nodes appeared, using current statuses.

The installer links this directory to `~/.config/herdr-app/clay-data`. Herdr's own live terminal registry, credentials, transcripts and Codex database stay in their original locations. Refresh reads local data only. It does not pull Git, contact external providers or approve requests.
