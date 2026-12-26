import { EpicTimeline } from '@scratchpad/epic-timeline'
import '@scratchpad/epic-timeline/style.css'
import { mount } from './mount'
import state from '../../../herdr/data/state.json'
import { schedule } from '../../../shared/mods/clay-board/schedule.js'
import './gantt.css'

mount(<main>
  <EpicTimeline
    themeStorageKey="scratchpad.color-scheme"
    plan={filter=>schedule(state,filter)}
    initialTicket={new URLSearchParams(location.search).get('ticket')}
    header={<header>
      <nav aria-label="Clay views"><a href="?view=company">Company</a><a href="?view=scenes">Scenes</a></nav>
      <div className="heading"><h1>Epic timeline</h1>{state.sample&&<span className="tag">Sample data</span>}</div>
      <p>Estimated from first appearance · One day per phase · Current status</p>
    </header>}
  />
</main>)
