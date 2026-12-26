import { useEffect, useRef, useState } from 'react'
import { mount } from './mount'
import { Canvas } from '@react-three/fiber'
import { SceneMeter } from './SceneMeter'
import { people, type Person } from './data'
import { OrbitSpace, projects, type Drag } from './OrbitSpace'
import { OrbitEffects, filters, type Filters } from './OrbitEffects'
import { request, busy, type Command, type Snapshot } from './OrbitWorld'
import './orbit.css'

function Bot({person}:{person:Person}){
  return <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden>
    <g fill={person.color}>
      <rect x="2" y="16" rx="3" width="36" height="12"/>
      <rect x="13" y="28" width="14" height="8" rx="4"/>
      <path d="M10 7H30V14H10Z"/>
      {person.role==='subagent'&&<circle cx="20" cy="4" r="3"/>}
      {person.role==='background'&&<ellipse cx="20" cy="5" rx="14" ry="2"/>}
    </g>
    <rect x="6" y="9" width="28" height="23" rx="9" fill="#ffefe3"/>
    <rect x="9" y="15" width="22" height="13" rx="6" fill="#29253a"/>
    <path d="M16 20V23M24 20V23" stroke="#8dfdf3" strokeWidth="3" strokeLinecap="round"/>
    {person.role==='agent'&&<path fill={person.color} d="M4 14V11H7A13 10 0 0 1 33 11H36V14Z"/>}
  </svg>
}

function useWorkers(){
  const [snapshot,set]=useState<Snapshot>()
  const [offline,disconnect]=useState(false)
  const [pending,setPending]=useState(false)
  const [error,report]=useState('')
  const sequence=useRef(0)
  const sending=useRef(false)
  useEffect(()=>{
    let timer:number
    let alive=true
    async function poll(){
      if(!sending.current){
        const n=++sequence.current
        try{
          const next=await request()
          if(alive&&n===sequence.current){
            disconnect(false)
            set(prev=>JSON.stringify(prev)===JSON.stringify(next)?prev:next)
          }
        }catch{
          if(alive&&n===sequence.current)disconnect(true)
        }
      }
      if(alive)timer=window.setTimeout(poll,2000)
    }
    void poll()
    return ()=>{alive=false;clearTimeout(timer)}
  },[])
  async function send(command:Command){
    if(sending.current||offline||!snapshot)return false
    ++sequence.current
    sending.current=true
    setPending(true)
    report('')
    try {
      set(await request(command,snapshot.token))
      return true
    } catch(err){
      report(err instanceof Error ? err.message : 'Request failed. Check the worker status.')
      return false
    } finally {
      sending.current=false
      setPending(false)
    }
  }
  return { snapshot:offline?undefined:snapshot, offline, pending, send, error, report }
}

function App(){
  const {snapshot,offline,pending,send,error,report}=useWorkers()
  const [paused,pause]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [reset,setReset]=useState(0)
  const [look,setLook]=useState(filters)
  const [drag,move]=useState<Drag|null>(null)
  const [goal,project]=useState(projects[0]?.id??'')
  const [worker,pick]=useState('')
  const [task,type]=useState('')
  const [view,setView]=useState<'start'|'job'>('start')
  const dialog=useRef<HTMLDialogElement>(null)
  const jobs=snapshot?.jobs??[]
  const active=jobs.filter(busy)
  const idle=snapshot?people.filter(p=>!active.some(j=>j.worker===p.id)):[]
  const person=people.find(p=>p.id===worker)
  const job=jobs.find(j=>j.worker===worker)
  const current=projects.find(g=>g.id===goal)
  function choose(id:string,who?:string){
    report('')
    project(id)
    pick(who || idle[0]?.id || '')
    type('')
    setView('start')
    dialog.current?.showModal()
  }
  function inspect(id:string){
    report('')
    pick(id)
    setView('job')
    dialog.current?.showModal()
  }
  async function stop(id:string){
    const target=active.find(j=>j.worker===id)
    if(!target||target.status!=='working')return
    if(await send({action:'stop',worker:id,id:target.id}))dialog.current?.close()
  }
  const dragged=people.find(p=>p.id===drag?.worker)
  const offlineText='Worker status unavailable. Open Orbit with pnpm dev at localhost:5173. Reconnecting…'
  return <main>
    <header>
      <a href="/?view=scenes">← Scenes</a>
      <h1>Orbit</h1>
      <div className="settings">
        <details>
          <summary>Effects</summary>
          <div className="effects">
            <strong>Post-processing</strong>
            {(Object.keys(filters) as (keyof Filters)[]).map(name=>
              <button role="switch" aria-checked={look[name]} key={name}
                onClick={()=>setLook({...look,[name]:!look[name]})}>{name}<i/></button>)}
            <button onClick={()=>setLook(filters)}>Reset effects</button>
          </div>
        </details>
        <button onClick={()=>pause(!paused)} aria-label={paused?'Resume motion':'Pause motion'}>{paused?'▶ Play':'Ⅱ Pause'}</button>
        <button onClick={()=>setReset(reset+1)} aria-label="Reset view" title="Reset view">↺</button>
      </div>
    </header>
    <section className="universe" aria-label="Epic planets">
      <Canvas orthographic camera={{position:[0,0,13],near:0.1,far:90}} frameloop={paused?'demand':'always'} dpr={[1,1.5]}
        fallback={<p>WebGL 2 is required to display planets. Use the worker buttons below.</p>}>
        <SceneMeter/>
        <OrbitSpace {...{paused,reset,active,choose,inspect}} returnBot={id=>void stop(id)} drag={move}/>
        <OrbitEffects look={look}/>
      </Canvas>
    </section>
    <footer>
      <section className={'dock'+(drag?' receiving':'')} id="idle-room">
        <div className="heading"><h2>Idle room</h2>
          <span>{drag?'Drop to stop work':snapshot?idle.length+' available':offline?'Offline':'Connecting…'}</span>
        </div>
        <div className="crew">
          {snapshot && idle.map(p=><button key={p.id} onClick={()=>choose(goal,p.id)}
            aria-label={'Assign '+p.name} draggable onDragStart={e=>{
              e.dataTransfer.setData('application/x-orbit-worker',p.id)
              e.dataTransfer.effectAllowed='move'
            }}><Bot person={p}/>{p.name}</button>)}
          {snapshot&&!idle.length&&<p>All workers have tasks.</p>}
          {offline&&<p>{offlineText}</p>}
        </div>
      </section>
      <section className="jobs" aria-label="Work status">
        {error&&<p role="alert">{error}</p>}
        {jobs.length===0 ? <p>Drag a worker to a planet, or select either to assign a task.<br/>Drag the sky to orbit · Scroll to zoom</p> :
          jobs.map(entry=><button key={entry.id} onClick={()=>inspect(entry.worker)}>
            <b>{people.find(p=>p.id===entry.worker)?.name}</b>
            {projects.find(p=>p.id===entry.goal)?.name} <span>{entry.status}</span>
          </button>)}
      </section>
    </footer>
    {drag&&dragged&&<div className="drag" style={{left:drag.x,top:drag.y}}><Bot person={dragged}/></div>}
    <dialog ref={dialog} aria-labelledby="dialog-title" onCancel={e=>{if(pending)e.preventDefault()}}>
      <button className="close" aria-label="Close" disabled={pending} onClick={()=>dialog.current?.close()}>×</button>
      {view==='start'? <form onSubmit={async e=>{
        e.preventDefault()
        if(task.trim()&&await send({action:'start',goal,worker,task:task.trim()}))dialog.current?.close()
      }}>
        <h2 id="dialog-title">Assign work</h2>
        <label>Epic<select value={goal} onChange={e=>project(e.target.value)}>
          {projects.map(p=><option key={p.id} value={p.id}>{p.name} · {p.kind}</option>)}
        </select></label>
        <div className="context"><p>{current?.title}</p>
          {current?.efforts.map(e=><span key={e.id}>{e.title}</span>)}
        </div>
        <label>Worker<select value={worker} onChange={e=>pick(e.target.value)}>
          {!idle.some(p=>p.id===worker)&&<option value={worker} disabled>Choose a worker</option>}
          {idle.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
        <label>What should {person?.name??'this worker'} do?
          <textarea rows={4} required maxLength={4000} placeholder="Describe the task and the result you want…" value={task} onChange={e=>type(e.target.value)}/>
        </label>
        <p>{offline?offlineText:!idle.length?'All workers have tasks.':'Starts a real read-only Codex task in Scratchpad. This uses your Codex plan. Workers can read project files and cannot edit them.'}</p>
        {job?.result&&<p>Copy the last result before starting. This worker keeps one result.</p>}
        <button className="primary" disabled={pending||!snapshot||!current||!idle.some(p=>p.id===worker)||!task.trim()}>{pending?'Starting…':'Start task'}</button>
      </form> : <section>
        <h2 id="dialog-title">{person?.name} · {job?.status??'Unavailable'}</h2>
        <p>{projects.find(p=>p.id===job?.goal)?.name}</p>
        {offline&&<p>{offlineText}</p>}
        {job?.result&&<pre>{job.result}</pre>}
        {job?.error&&<p role="alert">{job.error}</p>}
        {job&&busy(job)&&<button className="primary" disabled={pending||job.status==='stopping'} onClick={()=>void stop(worker)}>
          {job.status==='stopping'?'Stopping…':'Stop task and return to idle'}</button>}
      </section>}
      {error&&<p role="alert">{error}</p>}
    </dialog>
  </main>
}

mount(<App/>)
