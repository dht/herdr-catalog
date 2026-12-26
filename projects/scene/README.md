# Clay scenes

Open **Scenes** in Herdr WebKit for [Work graph and Spatial graph](http://127.0.0.1:5186/?view=scenes). The gallery also links to Agent studio and [Balance v1](src/versions/balance-v1/). Company opens by default. Gantt has a dedicated sidebar button.

For standalone development with Node.js 22.13+ and pnpm 10, run `pnpm install --frozen-lockfile`, `pnpm prepare:clay` and `pnpm dev` in the catalog root. Open the printed local address in a WebGL 2 browser. Run `pnpm build` to typecheck and bundle.

## Company

The [Company view](http://127.0.0.1:5186/?view=company) opens a full-window Three.js scene with a small FPS counter. The [optional dashboard](http://127.0.0.1:5186/?view=company&controls=1) also provides roster controls, replay and the renderer selector.

| Renderer | What runs | Setup |
| --- | --- | --- |
| [Three.js](http://127.0.0.1:5186/?view=company&engine=three) | [CompanyCity](src/CompanyCity.tsx) draws the interactive team view directly | Included with the web workspace |
| [Godot](http://127.0.0.1:5186/?view=company&engine=godot) | Isometric office with selectable workers | [Export the Godot project](../company-godot/README.md) |
| [Unity Web](http://127.0.0.1:5186/?view=company&engine=unity) | Unity scene using the roster bridge | [Export the Unity project](../company-unity/README.md). If only the FPS sample is available, it runs independently of the roster. |

The local server reads exported players from each engine’s ignored `web/` directory. The [Company SQLite guide](COMPANY-SQLITE.md) covers local storage, schema updates, recovery and the API boundary. Roster history, jobs and current answers stay in the private folder. Starting a real worker requires confirmation and uses the local Codex account.

### Company announcements

Use the speaker beside the FPS counter to turn on the facility PA for this visit. It plays one line immediately, then a different line every two to five minutes while Company is visible. The speaker button also stops playback. Each announcement has a short caption. A local English system voice reads the fixed lines when available. No microphone, remote voice service or project data is used.

### Live control and replay

Open **Company** in Herdr WebKit for the [catalog view](http://127.0.0.1:5186/?view=company). [Three.js components](../../packages/company-three/README.md) render the default scene. Drag a template by its name from **Agent Library** onto a project sign, platform or bot. Check the highlighted district and release to preview the assignment. Press Escape during the drag or cancel the confirmation to leave the roster unchanged. Confirming reserves one free seat and records the assignment in SQLite. It starts no agent process. Workflow and experiment templates are labels only. The native drag gesture requires the Herdr WebKit Company tab.

Open the [dashboard](http://127.0.0.1:5186/?view=company&controls=1) for the following controls.

- Drag a roster member onto a district, or select the worker and choose the destination. **Move team** previews a group reassignment. Stop active jobs before moving them.
- Select a ticket and drag its handle onto a worker in that project to prepare the job. Check the selected worker and ticket. The reviewer also needs two local commit IDs. Only confirmation launches a job.
- **Live sync** means the authenticated event stream is connected. An event prompts the page to fetch the new SQLite revisions. Polling covers disconnects and board changes.
- **Last night** uses the previous local 22:00 through 07:00. Playback shows recorded assignments and job transitions, compresses long idle gaps and locks commands. **Live** returns to the latest state. Herdr’s Codex subagent tree is a separate live source. These children are not replayed by Company.

## Archived scenes

[Solstice](../../archive/scenes/solstice/README.md) documents the post-processing pipeline. [Orbit](../../archive/scenes/orbit/) is stored outside the application. Neither has a live route or a gallery entry. Company owns its worker runner.

The [React Flow scenes skill](../../skills/react-flow-scenes/SKILL.md) includes a reusable example. Decision Flow remains an isolated regression fixture alongside the other archived decision views.


The [Inbox and OpenUI demo](src/archive/README.md) remain available as source and isolated browser fixtures. Old URLs lead to Scenes. The local decision CLI, records and API remain separate from the archived interface.

## Gantt

Choose **Gantt** in the Herdr WebKit sidebar for the [full timeline](http://127.0.0.1:5186/?view=gantt). Pan horizontally or use the week arrows to continue past scheduled work into future and previous years. Use **Today** or the date field to jump directly. **Fit** returns to the schedule.

Fold epics and efforts, filter for unfinished or blocked work, and select a ticket for its details. The first entry for a ticket in `state.history` anchors its estimated schedule. Each phase takes one calendar day in this estimate. Tickets without a recorded date stay unscheduled. Statuses reflect the current records.

## Local ticket API

During `pnpm dev`, the same local browser origin can read [state.json](../../herdr/data/state.json) through four GET routes. The API keeps the original `project` and `projects` keys for epics. Each request reads a fresh snapshot. Include the header `X-Clay-Read: 1`. No Jira account, database or separate server is needed.

| Route | Result |
| --- | --- |
| `/api/clay/projects` | Epics from `goals[]`, returned as `projects` |
| `/api/clay/efforts?project=clay` | `efforts` with an optional epic ID filter |
| `/api/clay/tickets?effort=clay-ecosystem&status=active` | `tickets` with either or both filters. Status accepts `open`, `active`, `blocked` and `done` |
| `/api/clay/tickets/clay-ui` | `ticket` alongside its `effort` and `project` |

For example, run this in the local page’s browser console.

```js
await fetch('/api/clay/tickets?status=blocked', {
  headers: { 'X-Clay-Read': '1' },
}).then(response => response.json())
```

Unknown ticket IDs return 404 and invalid filters return 400. The API omits sessions, attention requests and local links. For edits, use `pnpm clay:data update <id> '<JSON patch>'` in the repository root and compare the local board with state.example.json. Run `node --test projects/scene/test/tickets-api.test.mjs` to test with temporary records.

## Work graph and Spatial graph

Both views show the same [Clay records](../../herdr/data/state.json) across the entire pane. Select a node to highlight a branch. In [Work graph](http://127.0.0.1:5186/?view=graph), drag to pan and scroll to zoom. In [Spatial graph](http://127.0.0.1:5186/?view=spatial), drag to rotate and scroll to zoom. Reduced motion starts the 3D graph at rest.

Vite imports the records into the production bundle. Keep the sample safe to publish. Run `pnpm test` from Herdr Catalog for the route, interaction and simulation checks.

## Agent studio

Open [Agent studio](http://localhost:5173/?view=studio) from the gallery. Start with **Release team** or click **New flow** and edit its name above the canvas. Drafts stay in this browser’s local storage. Use one editing tab at a time. Keep private data and credentials out of drafts.

- Select a card, then add an agent, task or decision to connect it automatically. Click the canvas first for a separate path. Move cards by dragging. Connect existing steps by dragging between ports or using the inspector.
- Edit instructions and handoff conditions in the inspector. Follow a destination to center it, use **Back** to retrace a handoff, or jump to any step from the menu. These actions only navigate the diagram.
- **Ask OpenAI** is optional. Only **Request recommendation** sends the current step’s type, name and instructions with the direct destinations’ labels, names and types via the local server. The server substitutes temporary aliases for IDs. This may cost API credits. No agent runs and no recommendation is applied automatically. The editor also works without an API key.

Run `node --experimental-strip-types --test test/studio-model.test.mjs test/routes.test.mjs` here to check persistence, branching, navigation and opt-in behavior with simulated responses.
