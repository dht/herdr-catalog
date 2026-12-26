import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { calendarWeek, clampDay, dateWindow, localToday, weekBands, scrollForWeek } from './weeks'

type Row = {id:string; title:string; start:number; end:number; assignees?:string[]}
export type Ticket = Row & {
  done:number; status:string; next:string; doneWhen:string
  phases:{name:string; at:number; status:string}[]
}
export type Effort = Row & {tickets:Ticket[]}
export type Project = Row & {codename?:string; kind?:string; emoji?:string; efforts:Effort[]}
export type TimelinePlan = {
  start:number; end:number; columns:number[]; stride:number; projects:Project[]
}
export type TicketFilter = 'all' | 'remaining' | 'blocked'
export type EpicTimelineProps = {
  plan:TimelinePlan | ((filter:TicketFilter)=>TimelinePlan)
  initialTicket?:string|null
  initialDay?:number
  header?:ReactNode
  themeStorageKey?:string
}

const dateFormat = new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'})
const dateLabel = (day:number)=>dateFormat.format(calendar(day))
const statuses = ['done', 'active', 'blocked', 'open']
const filters = [['all','All'], ['remaining','Unfinished'], ['blocked','Blocked']] as const
const calendar = (day:number) => new Date(day*86400000)
const scope = (row:Project|Effort|Ticket) => Number.isFinite(row.start)
  ? dateLabel(row.start)+' – '+dateLabel(row.end-1) : 'Unscheduled'

function Assignees({row}:{row:Row}) {
  if (!row.assignees?.length) return null
  const title='Assigned · '+row.assignees.join(', ')
  return <span className="assignees" title={title} role="img" aria-label={title}>
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <circle cx="8" cy="5" r="3"/><path d="M2 15a6 5 0 0 1 12 0"/>
    </svg>{row.assignees.length}
  </span>
}

function Chevron({direction}:{direction:'right'|'down'|'left'}) {
  return <svg aria-hidden="true" className={'chevron '+direction} width="16" height="16" viewBox="0 0 16 16">
    <path d="M5.5 3 10.5 8 5.5 13" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
}

export function EpicTimeline({plan:source, initialTicket=null, initialDay, header:slot, themeStorageKey='epic-timeline.theme'}:EpicTimelineProps) {
  const [dark,setDark]=useState(false)
  useEffect(()=>{
    const preference=window.matchMedia?.('(prefers-color-scheme: dark)')
    let saved
    try { saved=window.localStorage.getItem(themeStorageKey) } catch { /* Private browsing can disable storage. */ }
    function apply(value:string|null|undefined) {
      setDark(value==='dark'||(value!=='light'&&!!preference?.matches))
    }
    function sync(event:StorageEvent) {
      if(event.key===themeStorageKey||event.key===null)apply(event.newValue)
    }
    apply(saved)
    window.addEventListener('storage',sync)
    return ()=>window.removeEventListener('storage',sync)
  },[themeStorageKey])
  function toggleDark(){
    setDark(!dark)
    try { window.localStorage.setItem(themeStorageKey,dark?'light':'dark') } catch { /* Keep the session toggle. */ }
  }

  const [filter,setFilter] = useState<TicketFilter>('all')
  const [detail,setDetail] = useState(false)
  const [folded,setFolded] = useState(new Set<string>())
  const [selection,select] = useState({id:initialTicket,phase:-1})
  const [view,setView]=useState<{day?:number,center?:number}>({day:initialDay})
  const [panned,setPanned]=useState<number>()
  const sheet=useRef<HTMLElement>(null)
  const scrollLeft=useRef(0)
  const panCenter=useRef<number|undefined>(undefined)
  const plan=useMemo(()=>typeof source==='function'?source(filter):source,[source,filter])
  const scheduled=Number.isFinite(plan.start)&&plan.end>plan.start
  const first=scheduled?plan.start:localToday()
  const overview=scheduled && view.day===undefined && !detail
  const focus=clampDay(Number.isFinite(view.day)?view.day!:first)
  const anchor=view.center??(overview?plan.start+Math.min((plan.end-plan.start)/2,42*plan.stride):focus)
  const {columns,stride,start,end}=dateWindow(anchor,plan.stride,plan.start)
  const days=end-start
  const weeks=weekBands(start,end)
  const selectedDay=panned??focus
  const week=calendarWeek(selectedDay)!
  const previous=calendarWeek(week.start-1)
  const next=calendarWeek(week.end)
  const fitColumns=Math.max(7,Math.min(84,plan.columns.length||28))

  function jump(day?:number){
    panCenter.current=undefined
    setPanned(undefined)
    setView({day})
  }

  useLayoutEffect(()=>{
    const element=sheet.current
    const axis=element?.querySelector<HTMLElement>('.calendar')
    const label=element?.querySelector<HTMLElement>('.dates .label')
    if (!element||!axis||!label) return
    const center=()=>{
      const viewport=element.clientWidth-label.offsetWidth
      const px=axis.offsetWidth/days
      if(!px||viewport<=0)return
      const target=calendarWeek(focus)!
      // Keep the first day visible in Fit on narrow screens. On wider ones
      // center the whole schedule. A manual pan retains its fractional offset.
      const mid=panCenter.current??(overview
        ? plan.start+Math.min(plan.end-plan.start,viewport/px)/2
        : (target.start+target.end)/2)
      element.scrollLeft=scrollForWeek(mid-start,mid-start,days,axis.offsetWidth,viewport)
      scrollLeft.current=element.scrollLeft
    }
    center()
    if(typeof ResizeObserver==='undefined')return
    const observer=new ResizeObserver(center)
    observer.observe(element)
    return ()=>observer.disconnect()
  },[view,detail,overview,focus,start,days,plan.start,plan.end])

  function pan(){
    const element=sheet.current
    const axis=element?.querySelector<HTMLElement>('.calendar')
    const label=element?.querySelector<HTMLElement>('.dates .label')
    if(!element||!axis?.offsetWidth||!label||Math.abs(element.scrollLeft-scrollLeft.current)<0.5)return
    scrollLeft.current=element.scrollLeft
    const viewport=element.clientWidth-label.offsetWidth
    const center=start+(element.scrollLeft+viewport/2)*days/axis.offsetWidth
    const day=clampDay(center)
    panCenter.current=center
    if(day!==selectedDay)setPanned(day)
    // Recycle the date strip before either end appears. Restoring the same
    // fractional day in the layout effect avoids a visible scroll jump.
    if(Math.min(center-start,end-center)<days/3 && dateWindow(center,stride,plan.start).start!==start){
      setView({day,center})
    }
  }
  const tickets = plan.projects.flatMap(p=>p.efforts.flatMap(e=>e.tickets))
  const hidden = (id:string) => folded.has(id)
  const toggle = (id:string) => {
    const changed = new Set(folded)
    if (changed.has(id)) changed.delete(id)
    else changed.add(id)
    setFolded(changed)
  }
  const inspect = (row:Ticket, index:number) =>
    select({id: selection.id===row.id && index===selection.phase ? null : row.id, phase:index})
  const position = (left:number,right:number):CSSProperties => ({
    left: (Math.max(left,start)-start)*100/days+'%',
    width: (Math.min(right,end)-Math.max(left,start))*100/days+'%'
  })
  const header = (p:Project|Effort, isProject=false) => {
    const rows = 'tickets' in p ? p.tickets : p.efforts.flatMap(e=>e.tickets)
    const name = 'codename' in p && p.codename || p.title
    return <div className={'row '+(isProject?'project':'effort')}>
      <button type="button" className="label" title={p.title} aria-expanded={!hidden(p.id)} onClick={()=>toggle(p.id)}>
        <Chevron direction={hidden(p.id)?'right':'down'}/>
        {'emoji' in p && <span>{p.emoji}</span>}
        <strong>{name}</strong>
        {'kind' in p && p.kind && <small>{p.kind}</small>}
        <Assignees row={p}/>
        <span className="count">{rows.filter(t=>t.status==='done').length}/{rows.length}</span>
      </button>
      <div className="lane">
        <span className="focus-band" aria-hidden="true" style={position(week.start,week.end)}/>
        {p.start<end&&p.end>start&&<div title={'Estimated span · '+scope(p)} className="span" style={position(p.start,p.end)}/>}
      </div>
    </div>
  }
  const ticket = (row:Ticket) => {
    const selected = selection.id===row.id
    const current = row.phases[selection.phase]
    const label = (i:number) => {
      const phase = row.phases[i]
      return phase.name+' · '+phase.status+(Number.isFinite(phase.at)?' · Est. '+dateLabel(phase.at):'')
    }
    return <Fragment key={row.id}>
      <div className={'row ticket'+(selected?' selected':'')}>
        <button type="button" className="label" aria-expanded={selected} title={row.title} onClick={()=>inspect(row,-1)}>
          <i className={row.status}/><span className="name">{row.title}</span>
          <Assignees row={row}/>
          <span className="count">{row.phases.length?row.done+'/'+row.phases.length:row.status}</span>
        </button>
        <div className="lane">
          <span className="focus-band" aria-hidden="true" style={position(week.start,week.end)}/>
          {Number.isFinite(row.start) ? row.phases.map((p,i)=>p.at>=start&&p.at<end&&
            <button type="button" className={'phase '+p.status} key={i} style={position(p.at,p.at+1)} title={label(i)}
              aria-label={row.title+' · '+label(i)} aria-pressed={selected && i===selection.phase} onClick={()=>inspect(row,i)}>
              {detail?p.name:p.status==='done'?'✓':p.status==='blocked'?'!':p.status==='active'?'●':''}
            </button>) : <small>Unscheduled</small>}
        </div>
      </div>
      {selected && <div className="details" aria-live="polite">
        <b>{row.title}</b><span>{row.status} · {Number.isFinite(row.start)?'Est. ':''}{scope(row)}</span>
        {!!row.assignees?.length && <p><strong>Assigned</strong> {row.assignees.join(', ')}</p>}
        {current && <p><strong>Phase {selection.phase+1}</strong> {label(selection.phase)}</p>}
        <div className="steps">{row.phases.map((p,i)=><button type="button" key={i} title={label(i)}
          className={p.status} aria-pressed={i===selection.phase} onClick={()=>select({id:row.id,phase:i})}>{p.name}</button>)}</div>
        <p><strong>Next</strong> {row.next}</p><p><strong>Done when</strong> {row.doneWhen}</p>
      </div>}
    </Fragment>
  }
  return <section className="epic-timeline" data-theme={dark?'dark':'light'} aria-label="Epic timeline">
    {slot}
    <div className="tools">
      {typeof source==='function'&&<div className="switch" role="group" aria-label="Filter tickets">{filters.map(([key,text])=>
        <button type="button" key={key} aria-pressed={filter===key} onClick={()=>{setFilter(key);jump(initialDay);setFolded(new Set())}}>{text}</button>)}</div>}
      <button type="button" onClick={()=>setFolded(folded.size?new Set():new Set(plan.projects.map(p=>p.id)))}>
        {folded.size?'Expand all':'Collapse all'}</button>
      <div className="week-nav" role="group" aria-label="ISO week navigation">
        <button type="button" aria-label="Previous week" disabled={!previous} onClick={()=>previous&&jump(previous.start)}><Chevron direction="left"/></button>
        <output aria-live="polite">{week.label+' · '+week.year}</output>
        <button type="button" aria-label="Next week" disabled={!next} onClick={()=>next&&jump(next.start)}><Chevron direction="right"/></button>
      </div>
      <div className="date-jump">
        <button type="button" onClick={()=>jump(localToday())}>Today</button>
        <input type="date" aria-label="Jump to date" min="0001-01-01" max="9999-12-31"
          value={calendar(selectedDay).toISOString().slice(0,10)}
          onChange={e=>{if(e.currentTarget.validity.valid&&e.currentTarget.value)jump(e.currentTarget.valueAsNumber/86400000)}}/>
      </div>
      <div className="switch" role="group" aria-label="Timeline zoom">
        <button type="button" aria-pressed={!detail&&view.day===undefined&&panned===undefined} title="Return to scheduled work" onClick={()=>{setDetail(false);jump()}}>Fit</button>
        <button type="button" aria-pressed={detail} onClick={()=>{setDetail(true);jump(selectedDay)}}>Phase names</button>
      </div>
      <button type="button" className="theme-toggle" aria-label="Dark mode" aria-pressed={dark}
        title={dark?'Switch to light mode':'Switch to dark mode'} onClick={toggleDark}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 9A6 6 0 1 1 7 2a5.5 5.5 0 0 0 7 7Z"/>
        </svg>
        Dark mode
      </button>
    </div>
    <section ref={sheet} onScroll={pan} className="sheet" aria-label="Gantt chart" tabIndex={0} style={{'--days':columns.length,'--fit':fitColumns,'--scale':detail?'112px':undefined} as CSSProperties}>
      <div className="table">
        <div className="row dates">
          <div className="label">
            <strong>{tickets.length} tickets</strong>
            <small>{calendar(selectedDay).getUTCFullYear()}</small>
          </div>
          <div className="calendar">
            {!!weeks.length && <div className="weeks" role="group" aria-label="ISO weeks">
              {weeks.map(w=>{
                const span = dateLabel(w.start)+' – '+dateLabel(w.end-1)
                const title = (w.grouped?'From ':'')+w.label+' · '+w.year+' · '+span
                return <div key={w.start} className="week" aria-current={selectedDay>=w.start&&selectedDay<w.end?'date':undefined} style={position(w.start,w.end)} title={title} aria-label={title}>
                  <b>{w.label}{w.grouped?'…':''}</b><span>{w.year}</span>
                </div>
              })}
            </div>}
            <span className="focus-band" aria-hidden="true" style={position(week.start,week.end)}/>
            <div className="axis">{columns.map((day,i)=>{
            const d=calendar(day)
            return <div key={day} className={d.getUTCDay()%6===0?'weekend':''} title={dateLabel(day)}>
              <b>{i===0||d.getUTCDate()===1||d.getUTCDay()===1?dateLabel(day).slice(0,3):'SMTWTFS'[d.getUTCDay()]}</b>
              <span>{d.getUTCDate()}</span>
            </div>
            })}</div>
          </div>
        </div>
        {plan.projects.map(p=><Fragment key={p.id}>{header(p,true)}
          {!hidden(p.id)&&p.efforts.map(e=><Fragment key={e.id}>{header(e)}{!hidden(e.id)&&e.tickets.map(ticket)}</Fragment>)}
        </Fragment>)}
        {!tickets.length&&<p className="empty">No matching tickets</p>}
      </div>
    </section>
    <footer><div>{statuses.map(s=><span key={s}><i className={s}/>{s}</span>)}</div>
      <span>{stride>1?stride+' days per column · ':''}Select a phase for its date and next action</span></footer>
  </section>
}
