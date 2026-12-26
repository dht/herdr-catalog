# Clay scene studies

The [gallery](http://localhost:5173/?view=scenes) links to seven independently loaded experiments. After installing dependencies, use **Start** beside **Scenes ↗** in Clay, then click the link or its chevron. The local server stays up when you close a browser tab. **Stop** disconnects all views and clears Orbit results. Finish any active Orbit and Company jobs first. If startup fails, run `pnpm dev` in a terminal for diagnostics. Clay leaves unrelated servers on port 5173 alone.

In Herdr WebKit, open the gallery in a Scenes tab. The toolbar shows **Render FPS** for Manhattan, Solstice, Orbit, Work graph and Spatial graph. It counts frames drawn by the main Three.js scene in the last second. Paused or settled scenes can reach zero until you interact with them. On the gallery and other pages without a 3D scene, **Web FPS** measures browser animation callbacks.

## Scene versions

The [gallery](http://localhost:5173/?view=scenes) keeps Manhattan, Work graph, Solstice, Spatial graph, Gantt, Orbit and Decision Flow available together. [Balance v1](http://localhost:5173/?view=balance) preserves the [original sculpture](src/versions/balance-v1/) from Scratchpad revision `4a02580`.

The [Company view](http://localhost:5173/?view=company) switches among three renderers in the same tab. WebKit hosts this page in Herdr. A regular browser can open it too.

| Renderer | What runs | Setup |
| --- | --- | --- |
| [Three.js](http://localhost:5173/?view=company&engine=three) | [CompanyCity](src/CompanyCity.tsx) draws the interactive team view directly | Included with the web workspace |
| [Godot](http://localhost:5173/?view=company&engine=godot) | Isometric office with selectable workers | [Export the Godot project](../company-godot/README.md) |
| [Unity Web](http://localhost:5173/?view=company&engine=unity) | Unity scene using the roster bridge | [Export the Unity project](../company-unity/README.md). If only the FPS sample is available, it runs independently of the roster. |

The local server reads exported players from each engine’s ignored `web/` directory. The [Company SQLite guide](COMPANY-SQLITE.md) covers local storage, schema updates, recovery and the API boundary. Roster history, jobs and current answers stay in the private folder. Starting a real worker requires confirmation and uses the local Codex account.

### Live control and replay

Open **Company** in Herdr WebKit for the [catalog view](http://127.0.0.1:5186/?view=company). [Three.js components](../../packages/company-three/README.md) render the default scene. Use the renderer selector for Godot or Unity. All three display the same assignments. Use Three.js for direct manipulation.

- Drag a roster member onto a district, or select the worker and choose the destination. **Move team** previews a group reassignment. Stop active jobs before moving them.
- Select a ticket and drag its handle onto a worker in that project to prepare the job. Check the selected worker and ticket. The reviewer also needs two local commit IDs. Only confirmation launches a job.
- **Live sync** means the authenticated event stream is connected. An event prompts the page to fetch the new SQLite revisions. Polling covers disconnects and board changes.
- **Last night** uses the previous local 22:00 through 07:00. Playback shows recorded assignments and job transitions, compresses long idle gaps and locks commands. **Live** returns to the latest state. Herdr’s Codex subagent tree is a separate live source. These children are not replayed by Company.

## Manhattan

[Manhattan](http://localhost:5173/) turns each effort into a construction site. Every ticket adds one circular floor. Its wedges show the ordered phases. Green means done, blue means active, orange means blocked and gray means open. The schedule shows that same sequence from left to right. Cell positions represent steps. No dates or durations are inferred.

From the catalog root with Node.js 22.13+ and pnpm 10, run the following.

```sh
pnpm install --frozen-lockfile
pnpm prepare:clay
pnpm dev
```

Open the printed local URL in a WebGL 2 browser. Drag to orbit and scroll or pinch to zoom. Select a floor or its schedule row to inspect the phases and definition of done. Select a site label to see its latest floor. **Reset view** restores the camera and clears the selection. **Pause** stops the animation. Use the moon or sun button to switch between the daytime model and a night view with illuminated windows. Manhattan follows the system color scheme until you choose a theme. It shares that preference with Gantt across tabs.

Select **Codex** on the ground pad at bottom right or use **Codex overview**. The orchestrator shows the teams and swarms across all sites. Open a site’s inspection link to see its first blocked floor, active work or remaining work. **Schedule →** restores the floor list.

The branch and terminal icons count simulated subagents and background processes. Crew cards show individual counts, and site markers sum those counts across assigned workers. Select a crew card to inspect the names. These are fictional preview assignments and have no connection to live Codex processes.

Drag a bot from the crew onto a site or its schedule section. For keyboard or touch, activate a bot and choose a site or **Move to idle**. Assignments are a local preview. **Reset crew** or reloading restores the initial assignments. This does not start agents or change the underlying tickets.

[Data](src/data.ts) maps [Clay state](../../herdr/data/state.json) to sites and defines the illustrative crew. [City](src/City.tsx) renders the scene with Three.js, React Three Fiber and Drei. [Builder](src/Builder.tsx) defines the bots. [Manhattan](src/Manhattan.tsx) manages the schedule and controls.

Run `pnpm build` for a TypeScript check and production bundle.

## Inbox and OpenUI

The gallery links to two additional tools. [OpenUI demo](http://localhost:5173/?view=openui) runs entirely on fictional examples. Switch between bars and a line, inspect exact values, select a response and choose **Try response**. **Reset demo** restores all examples. The demo never reads or writes local requests. It also works from a static build.

The [Inbox](http://localhost:5173/?view=inbox) needs `pnpm dev` on localhost. Agent requests appear automatically. Search by requester, title, ticket or context. Open a request, select one option, choose approve or reject, or draft a text reply. Only **Confirm decision** or **Send reply** saves it locally for the requesting agent. The UI executes no follow-up actions. The agent can read and acknowledge the reply. **Resolved** includes acknowledged replies. The URL `?view=inbox&id=<request-uuid>` opens a specific request. Unsaved drafts live in this tab until reload.

The [OpenUI package](../../packages/decision-ui/README.md) supplies the evidence views and response controls. The dev-only endpoint delegates to [the Inbox CLI](../../scripts/inbox.mjs) and checks loopback, browser origin, a session token, request ID and revision. The page polls every three seconds. Vite blocks direct access to the record folder and local JSON files. As with Orbit, use a trusted single-user machine without port forwarding. Local processes can imitate browser requests. The production bundle contains no local request records.

Run `node --test projects/scene/test/inbox-api.test.mjs projects/scene/test/routes.test.mjs` from the repository root to test the renderer, browser routes, access checks and temporary records.

## Gantt

Open the native **Gantt** tab beside Inbox. Choose **Full timeline ↗** for the [browser chart](http://localhost:5173/?view=gantt). Pan horizontally or use the week arrows to continue past scheduled work into future and previous years. Use **Today** or the date field to jump directly. **Fit** returns to the schedule.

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

## Orbit

Run `pnpm dev` and open [Orbit](http://localhost:5173/?view=orbit) on a trusted local Mac with a signed-in Codex CLI. Drag an idle worker to an epic planet or select either one. Enter a task and choose **Start task** to run a real Codex job using your account. Task text and any context Codex reads may go to the model. Use a trusted checkout and keep private data out of tasks.

Each worker has one fresh, ephemeral `codex exec` process at a time, started in the Scratchpad root. The server requests the read-only sandbox with on-request approvals, ignores user configuration and disables MCP servers, apps, plugins, hooks, web search and subagents. A checkout with `.codex/config.toml` disables launching. Read-only mode can still permit reads beyond the checkout. There is no interactive approval prompt here. Existing Herdr and Codex sessions remain separate.

Return a worker to **Idle room** or use **Stop task and return to idle** to cancel its process group. Closing the page leaves the task running. Reopen the page to recover the latest job per worker and up to 6,000 characters of its answer. Starting the next task replaces that worker’s previous result. Normal Vite shutdown stops active jobs and clears this in-memory list. Static builds and preview have no job API.

The development API requires a loopback connection on port 5173 and same-origin browser requests. Use it only on a trusted single-user machine without port forwarding. Other local processes can imitate browser requests. Run `node --test projects/scene/test/orbit-api.test.mjs` from the repository root to verify the Vite integration and exercise start, stop, refresh and error handling with simulated CLI processes.

## Work graph

Open [Work graph](http://localhost:5173/?view=graph) or open it from the gallery. Drag to pan, zoom with the scroll wheel and use **Fit graph** to recenter. Select a node or follow the links in the sidebar to inspect ticket progress, acceptance checks, sessions and open decisions.

**Replay** animates the additions in [state.json](../../herdr/data/state.json). Pause, scrub or choose a date to inspect one step. The force layout recalculates for each step. Only node arrivals are historical. Every visible ticket and request shows its current sample status. Vite imports the JSON at build time and watches it during development. Use sample data only when sharing the build.

## Solstice

Open [Solstice](http://localhost:5173/?view=effects) and choose **Split**. Drag the divider across the sun and the surrounding fins to compare the original and processed views of the same frame. Try Solar, Analog and Print. Toggle bloom, RGB shift, film grain, halftone and vignette independently or adjust their intensity. Pause to inspect a still frame. Orbit and zoom remain available.

## Spatial graph

Open [Spatial graph](http://localhost:5173/?view=spatial) to inspect the same records as Work graph in three dimensions. Drag to orbit, zoom and select a node. Repulsion spreads nodes apart, springs pull linked nodes together and damping slows motion. **Replay** starts from the same initial positions. **Reheat** nudges the current arrangement. Reduced motion starts with the graph at rest.

Run `pnpm test` from Scratchpad to exercise Vite requests and check deterministic settling at the extremes of the physics controls. These tests do not require a GPU.

## Decision Flow

Open [Decision Flow](http://localhost:5173/?view=flow) in the gallery or from Herdr’s **Scenes** menu. Explore the evidence for a fictional Atlas checkout release, then try **Hold**, **Pilot** or **Launch**. Review the selected rollout, edit it or confirm to see its effect. Reset to try a different branch.

[The local decision adapter](src/flowModel.ts) presents the same choice and evidence as the [OpenUI example](http://localhost:5173/?view=openui&id=atlas-checkout). Each view has its own in-memory copy. The adapter checks the sample’s identifier, revision and permitted answers. It follows the Inbox record shape and never fetches private requests or sends a decision to a server. Refreshing the page clears the simulation.

Run `node --experimental-strip-types --test projects/scene/test/flow-model.test.mjs projects/scene/test/routes.test.mjs` from the repository root for the model, schema and client checks.

## Agent studio

Open [Agent studio](http://localhost:5173/?view=studio) from the gallery or Decision Flow. Start with **Release team** or click **New flow** and edit its name above the canvas. Drafts stay in this browser’s local storage. Use one editing tab at a time. Keep private data and credentials out of drafts.

- Select a card, then add an agent, task or decision to connect it automatically. Click the canvas first for a separate path. Move cards by dragging. Connect existing steps by dragging between ports or using the inspector.
- Edit instructions and handoff conditions in the inspector. Follow a destination to center it, use **Back** to retrace a handoff, or jump to any step from the menu. These actions only navigate the diagram.
- **Ask OpenAI** is optional. Only **Request recommendation** sends the current step’s type, name and instructions with the direct destinations’ labels, names and types via the local server. The server substitutes temporary aliases for IDs. This may cost API credits. No agent runs and no recommendation is applied automatically. The editor also works without an API key.

Run `node --experimental-strip-types --test test/studio-model.test.mjs test/routes.test.mjs` here to check persistence, branching, navigation and opt-in behavior with simulated responses.
