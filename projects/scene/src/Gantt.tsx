import { EpicTimeline } from '@scratchpad/epic-timeline'
import '@scratchpad/epic-timeline/style.css'
import { mount } from './mount'
import { useMemo } from 'react'
import { assignedBoard } from './companyOverview'
import { useOverview } from './useOverview'
import { schedule } from '../../../shared/mods/clay-board/schedule.js'
import './gantt.css'

function Gantt(){
  const {overview,notice}=useOverview()
  const board=useMemo(()=>assignedBoard(overview),[overview])
  return <main>
    {notice}
    <EpicTimeline
      themeStorageKey="scratchpad.color-scheme"
      plan={filter=>schedule(board,filter)}
      initialTicket={new URLSearchParams(location.search).get('ticket')}
    />
  </main>
}

mount(<Gantt/>)
