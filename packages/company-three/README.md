# @scratchpad/company-three

This pnpm workspace package renders a project city with Three.js and React Three Fiber. It accepts a snapshot of workers and emits selection and drop events. The host owns history, permissions, persistence and execution. Rendering the city or selecting a bot never starts a job.

## Use in a React scene

Add `"@scratchpad/company-three": "workspace:*"` to the consumer's dependencies. Use the same React, React DOM, Three, Fiber and Drei peer versions as the scene app. This private package exports TypeScript source for bundlers such as Vite. Give the host an explicit height.

```tsx
import { useState } from 'react'
import { CompanyCity, ticketMime, type CompanyWorker } from '@scratchpad/company-three'

export function Preview({workers}: {workers: CompanyWorker[]}) {
  const [selected, select] = useState('')
  const [draft, prepare] = useState('')
  return <>
    <button draggable onDragStart={e => e.dataTransfer.setData(ticketMime, 'T-42')}>
      T-42 · Review the release
    </button>
    <div style={{height: 480}}>
      <CompanyCity workers={workers} projects={['Build', 'Test', 'Review']}
        selected={selected} onWorker={select}
        onProject={project => select(workers.find(w => w.project === project)?.id ?? '')}
        onDropTicket={(ticket, id) => prepare(ticket + ' → ' + id)}/>
    </div>
    <output>{draft}</output>
  </>
}
```

A worker needs a unique string `id`, `name`, `role`, `status` and a zero-based `project`. By default the three project names correspond to the mint, amber and lavender decks. A fourth project switches the city to a grid with adjacent bridges, automatic camera framing and panning. Passing custom `sites` opts out of the grid and uses the original camera framing.

Pass `progress` as one array per project, in project order. Each entry is a milestone with a `title` and `status`. Signs show completed milestones over the total. Hover a sign to see its milestones. Every live site, including the original three landmarks, renders one floor per effort from the bottom up, up to twelve. The round control tower and mirrored office towers share a status palette. Each sign shows the same colors in milestone order. A one-effort site shows the milestone name and status directly. A finished floor has lit windows and green trim. An unfinished floor shows framing with amber trim for active work, red for blocked work and slate for open work. A crane stays on site until all efforts are done. The model doesn't advance on a timer. Omit `progress` during historical playback when only a roster snapshot is available.

- The WebKit host opts into `progressBars` to show the same compact completion meter on each project sign. Each bar fills by the share of milestones marked done. The sign retains the count and full status tooltip.
- Passing `onRobotDrop(workerId, projectIndex)` enables dragging a bot directly to a different deck or its sign. A tap selects the worker. Dragging empty space still orbits the camera. Escape cancels the drag. The host validates the move and asks for confirmation before sending a command.
- The city reports `onFps` roughly once a second. `paused` freezes movement while allowing inspection and orbit controls.
- To move a worker, write its ID to `text/plain` during drag start. A valid district drop calls `onDropWorker(workerId, projectIndex)`.
- The native Agent Library dispatches a window `clay-library-drag` custom event with `detail` containing a `phase` of `move`, `drop` or `cancel`, the `template` ID, and viewport fractions `x` and `y` from the top left. A project sign, bot or deck can receive the drop. The scene highlights the district and emits `onDropTemplate(template, projectIndex)` on release. The host should verify the template and confirm the assignment.
- A ticket uses `ticketMime` and must land on a worker. The ticket type takes precedence over a text fallback. Omit either callback to disable that gesture. Validate incoming IDs, job state and permissions again in the host before making changes. Provide equivalent keyboard controls there.

## Compose a different view

| Import under `@scratchpad/company-three` | Reusable pieces |
| --- | --- |
| Package root | `CompanyCity` includes the canvas. `CompanyWorld` adds lighting, a grid, camera controls and districts inside an existing orthographic canvas. |
| `/atoms` | `SceneLabel` anchors a DOM element in 3D. `Model`, `WorkerRing`, `ProjectSign` and `DistrictGlow` render individual parts. |
| `/molecules` | `WorkerBot` renders one animated worker. `ProjectDistrict` filters a roster by project and shares role meshes. `TransitBridge` joins two sites. |
| `/geometry` | `createGeometryBatch`, `buildProjectModel`, `buildDistrictModel` and `buildWorkerModel` produce Three.js geometry. Dispose externally created meshes when the final consumer unmounts. |
| `/layout` | `companySites`, `workerRoles`, `workerSlot` and `workerColor` describe placement and appearance. |
| `/interactions` | `createCompanyPicker` resolves a ray through nested worker and district meshes. `bindCompanyDrops` attaches drag handlers and returns a cleanup function. |
| `/types` | Type-only imports for snapshots, sites, model parts and callbacks. |

## Checks

From the catalog root, run `pnpm --filter @scratchpad/company-three test`, `pnpm --filter @scratchpad/company-three typecheck` and `pnpm --filter scratchpad-scene build`. Tests exercise real Three.js geometry and raycasting with simulated drag events. Browser and GPU behavior require a separate visual check.
