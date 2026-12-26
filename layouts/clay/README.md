# Clay navigation

On launch, the macOS WebKit layout focuses the existing Company tab or opens one after the local space loads. Use the sidebar to open **Company**, **Scenes** and **Gantt** in local Herdr tabs. Reopening one focuses its existing single-pane tab in the current space. Choose a local space first when working remotely. The host manages the local server. The stock layout keeps its native **Epics** and **Gantt** tabs and separate browser controls.

**Orchestrator** returns to your pinned local Codex session. Click it with a local Codex session focused to set the first shortcut. Shift-click assigns a different session. Option-click clears the shortcut and leaves session history intact. A reused terminal address must match the original creation time.

The **Agent library** on the right filters [brief templates](../../shared/mods/clay-library/catalog.json) by role, workflow and experiment. Type a partial name or tag, star favorites and select a brief to copy it. Search relevance comes first, followed by favorites, recently copied briefs and catalog order. Copying a brief starts no jobs. Use **Library** in the footer to toggle the panel. To change templates in an installed profile, edit its `mods/clay-library/catalog.json` and click the reload icon.

Open **New Markdown tab** from the command palette with **⌘⇧P**. The tab bar keeps the Web shortcut. Project work is available through **Gantt**. The layout has no permanent project sidebar.

Select a subagent in the left tree to open a horizontal timeline below the main workspace. The left sidebar keeps its full height. Read events from left to right and scroll up for earlier events or down for later events. A fading edge indicates more events in that direction. Close the timeline to reclaim the full workspace height. The [activity guide](../../shared/mods/clay-agents/README.md) describes visibility and reporting.

The previous [native Inbox UI](../../archive/clay-inbox/native/README.md) is archived. Neither layout polls private decision counts.
