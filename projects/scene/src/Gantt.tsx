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
  />
</main>)
