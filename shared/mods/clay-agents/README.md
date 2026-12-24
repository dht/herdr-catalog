# Clay agent activity

The check box beside **Meta** and **Life** shows completed subagents by default. Clear it to hide them in the tree and focus card. Any unfinished descendants stay visible under the nearest remaining ancestor. Herdr remembers the setting between sessions.

Click a child in the left tree or its status dot in the focus card. Like the built-in Herdr agent list, Clay focuses a listed child’s pane or uses the built-in terminal peek for an unlisted live child terminal.

Codex’s internal subagents and background processes share a parent terminal. Selecting one highlights its row and opens **Activity** in the existing right sidebar. The sidebar refreshes about every four seconds. **Epics ×** dismisses it. **← Parent** in the left focus card returns one level up. Selection clears when the child disappears or the focused tab, terminal or space changes. Selecting an internal child never resumes an agent, sends input or opens a second terminal.

## Reading the activity

- A subagent shows its published work, run starts, tool request counts and recent events with local times. Adjacent tool requests of the same type share a line with the most recent time. The counts cover only the latest 2 MiB of the local event file. Tool requests alone cannot establish which commands succeeded. A completed run can still leave work unfinished.
- Background processes show a numeric command label and the first observation available in the recent process snapshots. A process disappears when it exits. Command text and output stay private.
- Only children descended from a live, explicitly mapped local Herdr Codex terminal qualify. The reader matches approved event headers and public report fields. It never displays conversation content, private reasoning, raw logs, tool inputs or outputs. The two sidebars share an opaque selection. Work reports stay outside the repository in owner-only files in `~/.local/state/clay-agents/`.

## Publishing a public work update

From the repository root, a named child can announce its current task and a verified result. For example, a child named `scene` working on Manhattan could run

```sh
python3 -B shared/mods/clay-agents/report.py scene building manhattan
python3 -B shared/mods/clay-agents/report.py scene checking manhattan
```

Choose `started`, `building`, `checking`, `done` or `blocked`. Add `--tests N` only for the actual number of passing tests verified for this work. The child name must match a unique live local mapping. The panel shows up to three recent reports, including reports from earlier runs in the same child thread. Any local user process with the same account can publish updates. Treat reports as self-reported progress.

Add topics as reviewed entries in [topics.json](topics.json). The first value is a brief public task description. The second is an optional public source basename. That label describes scope, without implying that the file was edited. The reporting command accepts only topic keys, stages and counts. Do not add private text or secrets to the catalog.
