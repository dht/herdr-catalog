import { useEffect, useRef, useState, type DragEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { Canvas } from '@react-three/fiber'
import { SceneMeter } from './SceneMeter'
import { City } from './City'
import { WorkBadges, supportLabel } from './WorkBadges'
import { briefing } from './coordination'
import { sites, people, phaseColors, nightColors, support } from './data'
import './manhattan.css'

const floors = sites.flatMap(site => site.floors)
const finished = floors.filter(floor => floor.phases.every(phase => phase.status === 'done')).length
const initial: Record<string, string | null> = Object.fromEntries(people.map(p => [p.id, p.site]))
const marks = { done: '✓', active: '•', blocked: '!', open: '' }
type Person = typeof people[number]

function Bot({ person }: { person: Person }) {
  return <svg className="bot" viewBox="0 0 36 36" aria-hidden>
    <rect x="2" y="15" width="32" height="11" rx="4" fill={person.color}/>
    <rect x="5" y="7" width="26" height="25" rx="9" fill="#fff9ea" stroke="#162738" strokeWidth="1.3"/>
    <rect x="8" y="15" width="20" height="13" rx="6" fill="#283849"/>
    {[14,22].map(x => <rect key={x} x={x-1.5} y="19" width="3" height="5" rx="1.5" fill="#abffea"/>)}
    <path d="M5 13a13 11 0 0 1 26 0h1a2 2 0 0 1 0 4H4a2 2 0 0 1 0-4Z" fill={person.color} stroke="#162738" strokeWidth="1.2"/>
    <path d="M17 3v7M20 3v7" stroke="#fff" opacity=".55" strokeWidth="1.6"/>
  </svg>
}

const colorScheme = 'scratchpad.color-scheme'
function useNightMode(){
  const [preference,choose]=useState<string|null>(()=>{
    try { return window.localStorage.getItem(colorScheme) } catch { return null }
  })
  const [system,setSystem]=useState(()=>matchMedia('(prefers-color-scheme: dark)').matches)
  const dark=preference==='dark'||(preference!=='light'&&system)
  useEffect(()=>{
    const media=matchMedia('(prefers-color-scheme: dark)')
    const update=()=>setSystem(media.matches)
    const sync=(event:StorageEvent)=>{
      if(event.key===colorScheme||event.key===null)choose(event.newValue)
    }
    media.addEventListener?.('change',update)
    window.addEventListener('storage',sync)
    return ()=>{
      media.removeEventListener?.('change',update)
      window.removeEventListener('storage',sync)
    }
  },[])
  function toggle(){
    const value=dark?'light':'dark'
    choose(value)
    try { window.localStorage.setItem(colorScheme,value) } catch { /* Still usable without storage. */ }
  }
  return {dark,toggle}
}

function App() {
  const {dark,toggle}=useNightMode()
  const colors=dark?nightColors:phaseColors
  const [overview, setOverview] = useState(false)
  const [selected, select] = useState<string | null>(null)
  const [reset, setReset] = useState(0)
  const [paused, setPaused] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [assignments, setAssignments] = useState(initial)
  const [person, choose] = useState<Person | null>(null)
  const [drop, setDrop] = useState<string | null>(null)
  const [notice, announce] = useState('')
  const modal = useRef<HTMLDialogElement>(null)
  const details = useRef<HTMLElement>(null)
  const floor = floors.find(f => f.id === selected)
  const site = sites.find(s => s.floors.some(f => f.id === selected))
  const idle = people.filter(p => !assignments[p.id])
  const changed = people.some(p => assignments[p.id] !== p.site)
  const reports = sites.map(site => ({site, ...briefing(site,people,assignments)}))
  const blocked = reports.reduce((sum,item)=>sum+item.blocked.length,0)
  function command() {
    select(null)
    setOverview(!overview)
    if(!overview && matchMedia('(max-width:850px)').matches)
      requestAnimationFrame(()=>document.getElementById('command')?.scrollIntoView({block:'start'}))
  }
  const action = paused ? 'Resume' : 'Pause'
  function inspect(id: string | null) {
    setOverview(false)
    select(id)
    if (id) requestAnimationFrame(() => {
      if (matchMedia('(max-width:850px)').matches) details.current?.scrollIntoView({ block:'nearest' })
      else document.getElementById('ticket-' + id)?.scrollIntoView({ block:'nearest' })
    })
  }
  function assign(id: string, destination: string | null) {
    const actor = people.find(p => p.id === id)
    const target = sites.find(s => s.id === destination)
    if (!actor || (destination !== null && !target)) return
    setAssignments(current => ({ ...current, [id]: destination }))
    announce(actor.name + (target ? ' assigned to ' + target.name : ' is now idle'))
    setDrop(null)
    modal.current?.close()
  }
  function target(id: string | null) {
    return {
      onDragOver(e: DragEvent) {
        if (!e.dataTransfer.types.includes('text/plain')) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        setDrop(id ?? 'idle')
      },
      onDragLeave(e: DragEvent) {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(null)
      },
      onDrop(e: DragEvent) {
        e.preventDefault()
        setDrop(null)
        assign(e.dataTransfer.getData('text/plain'), id)
      }
    }
  }
  function worker(p: Person) {
    const location = sites.find(s => s.id === assignments[p.id])
    return <button key={p.id} draggable aria-haspopup="dialog"
      aria-label={'Assign ' + p.name + ', ' + p.role + ', ' + (location?.name ?? 'idle')+
        ', '+supportLabel([p])}
      onDragStart={e => { e.dataTransfer.setData('text/plain', p.id); e.dataTransfer.effectAllowed = 'move' }}
      onDragEnd={() => setDrop(null)}
      onClick={() => { choose(p); modal.current?.showModal() }}>
      <Bot person={p}/><span>{p.name}<small>{location?.name ?? p.role}</small><WorkBadges team={[p]}/></span>
    </button>
  }
  return <main data-theme={dark?'dark':'light'}>
    <header className="line">
      <div className="brand">
        <a href="/?view=scenes">← Scenes</a>
        <div className="logo" aria-hidden><i/><i/><i/></div>
        <h1>Manhattan</h1>
      </div>
      <div className="actions">
        <small>Local preview</small>
        <button className="theme-toggle" aria-label="Dark mode" aria-pressed={dark}
          title={dark?'Switch to light mode':'Switch to dark mode'} onClick={toggle}>
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor"
            strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            {dark ? <><circle cx="10" cy="10" r="3.5"/>
              <path d="M10 1v2m0 14v2M1 10h2m14 0h2M3.6 3.6 5 5m10 10 1.4 1.4m0-12.8L15 5M5 15l-1.4 1.4"/></> :
              <path d="M17.8 11.7A8 8 0 0 1 8.3 2.2a8 8 0 1 0 9.5 9.5Z"/>}
          </svg><span>{dark?'Light':'Dark'}</span>
        </button>
        <button aria-label={action+' builders'} onClick={() => setPaused(!paused)}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
            <path d={paused?'M3 1L15 8L3 15Z':'M3 2H7V14H3ZM10 2H14V14H10Z'}/>
          </svg><span>{action}</span>
        </button>
        <button aria-label="Reset view" onClick={() => { setReset(r => r+1); inspect(null) }}>
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M3 4v5h5M3 9a7 7 0 1 1 1.3 5"/>
          </svg><span>Reset view</span>
        </button>
      </div>
    </header>
    <div className="workspace">
      <div className="district">
        <section className="stage" aria-label="Interactive construction sites">
          <div className="scene">
            <Canvas orthographic shadows frameloop={paused?'demand':'always'} camera={{position:[5,10.3,13],zoom:65,near:0.1,far:100}}
              dpr={[1,1.75]} fallback={<p>This scene needs WebGL 2.</p>} onPointerMissed={() => select(null)}>
              <SceneMeter/>
              <City dark={dark} selected={selected} paused={paused} reset={reset} onSelect={inspect}
                assignments={assignments} onAssign={assign} overview={overview} onOverview={command}/>
            </Canvas>
          </div>
          <span className="hint">Drag to orbit · Scroll to zoom · Select a floor</span>
        </section>
        <section className="crew">
          <div className="line">
            <div className="crew-heading"><h2>Site crew</h2>
              <button className="command-toggle" aria-pressed={overview} onClick={command}>
                <span aria-hidden>❖</span> Codex overview
              </button>
            </div>
            {changed && <button className="link" onClick={() => { setAssignments(initial); announce('Assignments reset') }}>Reset crew</button>}
          </div>
          <p className="caption">Drag or click to assign. Preview counts show subagents and background processes, in that order.</p>
          <div className={'roster'+(drop==='idle'?' dropping':'')} {...target(null)}>
            <strong>Idle · {idle.length}</strong>{idle.map(worker)}
            {!idle.length && <small>Drop a bot here to unassign.</small>}
          </div>
          <div className="roster">
            <strong>On site</strong>{people.filter(p => assignments[p.id]).map(worker)}
            {idle.length === people.length && <small>All crew members are idle.</small>}
          </div>
          <span className="sr" role="status">{notice}</span>
        </section>
      </div>
      {overview ? <aside id="command" aria-label="Codex orchestrator overview">
        <section className="schedule">
          <div className="line">
            <h2>Codex · Orchestrator</h2>
            <button className="link" onClick={command}>Schedule →</button>
          </div>
          <p className="caption">One coordinator across all site teams and swarms. Preview only.</p>
          <div className="summary">
            <span><b>{sites.length}</b> Sites</span>
            <span><b>{people.length-idle.length}</b> Assigned</span>
            <span><b>{blocked}</b> Blocked floors</span>
          </div>
        </section>
        <section className="timeline">
          {reports.map(({site:s,team,progress,total,status,focus},i)=>
            <section key={s.id} className={'site report'+(drop===s.id?' dropping':'')} {...target(s.id)}>
              <div className="line">
                <h3><span className="site-no">{i+1}</span>{s.name}</h3>
                <small><i className="dot" style={{background:colors[status]}}/>{status}</small>
              </div>
              <div className="phase-total">
                <progress max={Math.max(total,1)} value={progress} aria-label={s.name+' phases complete'}/>
                <small>{progress} / {total} phases</small>
              </div>
              <div className="members">
                {!team.length ? <small>{status==='done'?'No crew assigned':'Drop a bot here to staff this site'}</small> : <>
                  <small>{team.length>1?'Swarm':'Team'}</small>
                  {team.map(p=><button key={p.id} onClick={()=>{choose(p);modal.current?.showModal()}}
                    title={'Reassign '+p.name+' · '+p.role}><Bot person={p}/>{p.name}<WorkBadges team={[p]}/></button>)}
                </>}
              </div>
              {focus&&<button className="focus" onClick={()=>inspect(focus.id)}>
                <span>{status==='blocked'?'Inspect blocker':status==='done'?'Review':'Inspect'} · {focus.name}</span> ↗
              </button>}
            </section>)}
        </section>
      </aside> : <aside aria-label="Construction schedule">
        <section className="schedule">
          <div className="line"><h2>Build schedule</h2><small>{finished} of {floors.length} floors done</small></div>
          <p className="caption">Each site is an effort. Each floor is a ticket. Its wedges show the phases in order, from left to right below.</p>
          <div className="legend">
            {(['done','active','blocked','open'] as const).map(status =>
              <span key={status}><i className="dot" style={{background:colors[status]}}/>{status[0].toUpperCase()+status.slice(1)}</span>)}
          </div>
        </section>
        <section className="timeline">
          {sites.map((s, i) => <section className={'site'+(drop===s.id?' dropping':'')} key={s.id} {...target(s.id)}>
            <div className="line">
              <h3><span className="site-no">{i+1}</span>{s.name}</h3>
              <div className="team">
                {people.filter(p => assignments[p.id] === s.id).map(p =>
                  <button key={p.id} aria-label={'Reassign '+p.name} title={p.name} onClick={() => { choose(p); modal.current?.showModal() }}>
                    <Bot person={p}/>
                  </button>)}
              </div>
            </div>
            {s.floors.map((f,j) => <button className="ticket" id={'ticket-'+f.id} key={f.id}
              aria-pressed={selected === f.id} onClick={() => inspect(selected === f.id ? null : f.id)}>
              <span className="floor"><b>F{j+1}</b>{f.name}</span>
              <span className="cells">{f.phases.map((phase,k) =>
                <i key={k} className={phase.status} style={{backgroundColor:colors[phase.status]}}
                  title={phase.name+' · '+phase.status}><span aria-hidden>{marks[phase.status]}</span>
                  <span className="sr">{phase.name} {phase.status}</span>
                </i>)}</span>
            </button>)}
          </section>)}
        </section>
        {floor && site && <section ref={details} className="inspect" aria-live="polite">
          <small>{site.name} · Floor {site.floors.indexOf(floor)+1}</small>
          <div className="line"><h3>{floor.name}</h3><button aria-label="Close floor details" onClick={() => select(null)}>×</button></div>
          <ol>{floor.phases.map((phase,i) => <li key={i}>
            <i className="dot" style={{background:colors[phase.status]}}/>
            <span>{i+1}. {phase.name} <small>{phase.status}</small></span>
          </li>)}</ol>
          <strong>Definition of done</strong><p>{floor.doneWhen}</p>
        </section>}
      </aside>}
    </div>
    <dialog ref={modal} aria-labelledby="assignment-title">
      <div className="line"><h2 id="assignment-title">Assign {person?.name}</h2>
        <button onClick={() => modal.current?.close()} aria-label="Close assignments">×</button></div>
      {person && <>
        <small>{person.role} · Local preview only</small>
        <div className="child-list">
          <p>Subagents · {support[person.id]?.subagents.join(', ') || 'None'}</p>
          <p>Background · {support[person.id]?.background.join(', ') || 'None'}</p>
        </div>
        <div className="choices">
          {sites.map((s,i) => <button key={s.id} aria-pressed={assignments[person.id]===s.id} onClick={() => assign(person.id, s.id)}>
            <span className="site-no">{i+1}</span>{s.name}<span>{assignments[person.id]===s.id?'✓':''}</span>
          </button>)}
          <button aria-pressed={!assignments[person.id]} onClick={() => assign(person.id, null)}>
            Move to idle<span>{!assignments[person.id]?'✓':''}</span>
          </button>
        </div>
      </>}
    </dialog>
  </main>
}

createRoot(document.getElementById('root')!).render(<App/>)
