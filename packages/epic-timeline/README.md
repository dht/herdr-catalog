# Epic timeline

A React 19 component for a hierarchy of epics, efforts, tickets and daily phases. It has no data fetching, router or application dependencies. Consumers supply a schedule and an optional heading. Styles are scoped to `.epic-timeline` and can be imported once in the host.

## Install in another pnpm workspace

Copy this directory without `node_modules` into a path matched by the destination's workspace configuration. Add `"@scratchpad/epic-timeline": "workspace:*"` to the React app's dependencies and run `pnpm install`. The package exports TypeScript source, so use a bundler that handles TSX, such as Vite.

## Render a small schedule

```tsx
import { EpicTimeline, type TimelinePlan } from '@scratchpad/epic-timeline'
import '@scratchpad/epic-timeline/style.css'

const start = Date.parse('2027-01-03T00:00:00Z') / 86400000
const span = {start, end: start+2}
const plan: TimelinePlan = {
  ...span, columns: [start, start+1], stride: 1,
  projects: [{
    ...span, id: 'guide', title: 'Field guide',
    efforts: [{
      ...span, id: 'print', title: 'Print edition',
      tickets: [{
        ...span, id: 'proof', title: 'Sign off the proof',
        status: 'active', done: 1, next: 'Review the cover',
        doneWhen: 'The printer accepts the approved proof.',
        phases: [
          {name: 'Prepare', at: start, status: 'done'},
          {name: 'Review', at: start+1, status: 'active'}
        ]
      }]
    }]
  }]
}

export function ReleasePlan() {
  return <EpicTimeline plan={plan} header={<h1>Publication plan</h1>}/>
}
```

## Data and controls

- Use globally unique IDs. Dates are integer days since 1970-01-01 UTC. Each span includes its start and excludes its end. Use the same date scale for the columns, phases and parent spans. Unscheduled rows take `NaN` for both boundaries. An empty chart accepts `columns: []` and `NaN` boundaries.
- `columns` contains the first day of each axis cell. `stride` is the positive number of days per cell, usually 1. Each phase occupies one day. Use statuses `open`, `active`, `blocked` and `done` for the built-in colors. The display uses estimated dates.
- A static plan hides the filter control. Pass `plan={filter => buildPlan(filter)}` to expose All, Unfinished and Blocked. The callback receives `'all'`, `'remaining'` or `'blocked'` and should return the filtered rows and recomputed spans.
- `initialTicket` opens a ticket. `initialDay` focuses its ISO week even outside the data. By default **Fit** shows the schedule starting at the first dated ticket. Empty and undated plans start at today’s local date.
- Navigate **Previous week** and **Next week** across year boundaries, jump with the date field, or choose **Today**. **Phase names** zooms in on the selected week. **Fit** returns to the plan. These controls work with and without tickets.
- Horizontal scrolling recycles 168 columns without changing the day scale. The date field supports years 0001–9999. Only the visible range of each scheduled bar is drawn. Moving into an empty week leaves dates and tickets untouched.
- The root defaults to full viewport height. Set `.epic-timeline { height: 36rem }` in the host to embed a shorter chart.

## Color mode

The **Dark mode** toggle follows the browser's preferred color scheme on first load and stores an explicit choice locally under `epic-timeline.theme`. Pass `themeStorageKey` to separate preferences for different pages. Blocked storage leaves the switch usable for the current session. Override scoped custom properties such as `--page`, `--text`, `--surface`, `--plum` and `--week-focus` on `.epic-timeline[data-theme="dark"]` to customize the palette.
