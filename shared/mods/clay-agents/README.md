# Clay agent activity

The check box beside **Main** and **Toolbox** shows completed subagents by default. Clear it to hide them in the tree and focus card. Any unfinished descendants stay visible under the nearest remaining ancestor. Herdr remembers the setting between sessions. The archive icon below the tree prunes completed internal subagents in this space. **Restore** reveals them again. Pruning preserves their history, active descendants and new completions.

The left tree shows each named subagent’s latest public assignment and reported stage when available. Compact rows keep the full label in their tooltip. The status dot comes from the session lifecycle and may differ from a previous report.

Click a child in the left tree or its status dot in the focus card. Like the built-in Herdr agent list, Clay focuses a listed child’s pane or uses the built-in terminal peek for an unlisted live child terminal.

Codex’s internal subagents and background processes share a parent terminal. Selecting one highlights its row and opens **Activity** below the main workspace. The left sidebar keeps its full height. Time advances from left to right. The timeline refreshes about every four seconds. Scroll up to move left and down to move right. Horizontal swipes work directly. The virtual list renders the visible range and follows new events while you are at the end. Use **×** to dismiss it. **← Parent** in the left focus card returns one level up. Selection clears when the child disappears or the focused tab, terminal or space changes. Selecting an internal child never resumes an agent, sends input or opens a second terminal.

## Reading the activity

- The header shows the latest public assignment and reported passing tests when available. Hover the assignment for scope and counts. The total and output token figures come from the most recent valid cumulative usage snapshot. Output is a subset of total tokens. Missing counters stay hidden. The reader covers the latest 2 MiB, keeping up to 128 grouped events and 12 public updates. The timeline groups low-level requests between milestones. Tool requests alone cannot establish which commands succeeded. A completed run can still leave work unfinished.
- Background processes show a numeric command label and the first observation available in the recent process snapshots. A process disappears when it exits. Command text and output stay private.
- Only children descended from a live, explicitly mapped local Herdr Codex terminal qualify. The reader matches approved event headers, numeric token counters and public report fields. It never displays conversation content, private reasoning, raw logs, tool inputs or outputs. The tree and timeline share an opaque selection. Work reports stay outside the repository in owner-only files in `~/.local/state/clay-agents/`.

## Linking an interactive Codex session

Resumed terminals are discovered through Herdr’s local mapping. For a fresh interactive Codex launch without that mapping, the parent agent can run `python3 -B "$HERDR_APP_HOME/mods/clay-agents/children.py" --bind` from the current WebKit terminal. If the WebKit lab profile is installed in its default location and the variable is unset, use `python3 -B ~/.local/share/herdr-webkit-lab/app/mods/clay-agents/children.py --bind`. The helper verifies a live matching terminal, foreground Codex process and root thread. Its owner-only mapping expires logically when the foreground process, terminal generation or profile changes. Subagents cannot bind themselves. Use the same profile’s `report.py` to publish work.

## Publishing a public work update

From the repository root, a named child can announce its current task and a verified result. For example, a child named `scene` working on Company could run

```sh
python3 -B shared/mods/clay-agents/report.py scene building company-render
python3 -B shared/mods/clay-agents/report.py scene checking company-render
```

Choose `started`, `building`, `checking`, `done` or `blocked`. Add `--tests N` only for the actual number of passing tests verified for this work. The child name must match a unique live local mapping. The panel shows up to three recent reports, including reports from earlier runs in the same child thread. Any local user process with the same account can publish updates. Treat reports as self-reported progress.

Add topics as reviewed entries in [topics.json](topics.json). The first value is a brief public task description. The second is an optional public source basename. That label describes scope, without implying that the file was edited. The reporting command accepts only topic keys, stages and counts. Do not add private text or secrets to the catalog.
