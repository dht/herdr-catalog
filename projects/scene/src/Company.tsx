import {Component, useEffect, useRef, useState, type ReactNode} from 'react'
import {mount} from './mount'
import {CompanyCity, ticketMime} from './CompanyCity'
import {followCompany, replayWindow} from './companyLive'
import './company.css'

type Worker={id:string;name:string;team:string;role:string;status:string;project:number;ticket?:string;ref?:string}
type Frame={revision:number;at:number;label:string;workers:Worker[]}
type Engine='three'|'godot'|'unity'
type Ticket={id:string;title:string;doneWhen:string;project:number;status:string}
type State={token:string;revision:number;first:number;projects:string[];tickets:Ticket[];history:Frame[]
  engines:Record<'godot'|'unity',string|null>;results:Record<string,string>;storageError:boolean;maxActive:number}
const accents=['#54e6c0','#ffc375','#c5a6ff']
const busy=(w:Worker)=>['working','stopping'].includes(w.status)
const time=(at:number)=>new Date(at).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'})
const query=new URLSearchParams(location.search)

function useCompany(){
  const [state,setState]=useState<State>(),[online,connect]=useState(false),[pending,wait]=useState(false),[error,report]=useState('')
  const [streaming,stream]=useState(false)
  const active=useRef(true),sending=useRef(false),current=useRef<State|undefined>(undefined)
  async function request(command?:object) {
    const prev=current.current
    const headers:Record<string,string>={'x-clay-company':'1'}
    if(prev) {
      headers['x-clay-token']=prev.token
      headers['x-clay-after']=String(prev.revision)
    }
    if(command) headers['Content-Type']='application/json'
    const res=await fetch('/api/company',{headers,method:command?'POST':'GET',cache:'no-store',redirect:'error',
      body:command?JSON.stringify({...command,commandId:crypto.randomUUID(),revision:prev?.revision}):undefined,signal:AbortSignal.timeout(7000)})
    if(!res.headers.get('content-type')?.includes('application/json')) throw Error('Start the catalog development server to use Company.')
    const data=await res.json()
    if(!res.ok) throw Error(data.error)
    if(!active.current || prev!==current.current) return
    if(!prev) report('')
    connect(true)
    if(prev && data.token===prev.token) {
      data.history=[...prev.history.filter(h=>h.revision>=data.first),...data.history]
      if(data.first===prev.first && data.storageError===prev.storageError && data.revision===prev.revision && JSON.stringify(data.engines)===JSON.stringify(prev.engines)
        && JSON.stringify(data.tickets)===JSON.stringify(prev.tickets) && JSON.stringify(data.projects)===JSON.stringify(prev.projects)) return
    }
    current.current=data
    setState(data)
  }
  const wake=useRef(()=>{})
  useEffect(()=>{
    let timer:number, reading=false, queued=false, disposed=false
    active.current=true
    async function poll(){
      if(disposed)return
      clearTimeout(timer)
      if(reading||sending.current){queued=true;return}
      reading=true
      try {await request()} catch(e) {connect(false);if(!current.current) report((e as Error).message)}
      reading=false
      if(!disposed) timer=window.setTimeout(poll, queued?0:streaming?8000:1600)
      queued=false
    }
    wake.current=()=>void poll()
    void poll()
    return ()=>{disposed=true;active.current=false;clearTimeout(timer)}
  },[streaming])
  useEffect(()=>{
    const token=state?.token
    if(!token)return
    const controller=new AbortController()
    const {signal}=controller
    let timer:number
    async function listen(){
      try {
        await followCompany(token!,signal,()=>{if(!signal.aborted){stream(true);wake.current()}})
      } catch { /* Poll until the server becomes available again. */ }
      if(!signal.aborted) {
        stream(false)
        wake.current()
        timer=window.setTimeout(listen,3000)
      }
    }
    void listen()
    return ()=>{controller.abort();clearTimeout(timer)}
  },[state?.token])
  async function send(command:object){
    if(!online || sending.current)return
    wait(true);sending.current=true;report('')
    try{await request(command)}catch(e){report((e as Error).message)}
    finally{sending.current=false;wait(false);wake.current()}
  }
  return {state,online,streaming,pending,error,send,report}
}

class SceneBoundary extends Component<{children:ReactNode}> {
  state={failed:false}
  static getDerivedStateFromError(){return {failed:true}}
  render(){return this.state.failed?<p className="notice">3D unavailable. Use the roster controls or another renderer.</p>:this.props.children}
}

function App(){
  const {state,online,streaming,pending,error,send,report}=useCompany()
  const [selection,select]=useState('w2'),[teamMode,setTeam]=useState(false)
  const [engine,setEngine]=useState<Engine>(query.get('engine')==='unity'?'unity':query.get('engine')==='godot'?'godot':'three')
  const [fps,meter]=useState(0), [paused,pause]=useState(false)
  const [replay,seek]=useState<number|null>(null),[playing,play]=useState(false),[night,setNight]=useState(false)
  const [ticket,setTicket]=useState(''),[base,setBase]=useState(''),[head,setHead]=useState('')
  const iframe=useRef<HTMLIFrameElement>(null)
  const [confirm,setConfirm]=useState<{title:string;detail:string;command:object;revision:number;token:string}|null>(null)
  const last=state?.history.at(-1)
  const [clock,tick]=useState(Date.now)
  useEffect(()=>{const t=setInterval(()=>tick(Date.now()),30000);return ()=>clearInterval(t)},[])
  const history=replayWindow(state?.history??[],night,Math.max(clock,last?.at??0))
  const live=replay===null
  const frame=live?last:history.find(h=>h.revision===replay)??history[0]
  const index=frame?history.indexOf(frame):-1
  const workers=frame?.workers??[]
  const worker=workers.find(w=>w.id===selection)??workers[0]
  const tickets=state?.tickets.filter(t=>t.project===worker?.project)??[]
  const chosen=tickets.find(t=>t.id===ticket)??tickets.find(t=>t.id===worker?.ticket)??tickets.find(t=>t.status!=='done')??tickets[0]
  const running=workers.filter(busy).length
  const attention=workers.filter(w=>w.status==='failed'||w.status==='interrupted')
  const completed=workers.filter(w=>w.status==='done').length
  const can=online && !state?.storageError && live && !pending && !confirm
  useEffect(()=>{
    if(!playing || !state)return
    if(index<0 || index>=history.length-1){play(false);return}
    const timer=setTimeout(()=>seek(history[index+1].revision),Math.min(2200,Math.max(400,(history[index+1].at-history[index].at)/60)))
    return ()=>clearTimeout(timer)
  },[playing,index,night,state])
  useEffect(()=>{
    if(!state || !worker)return
    const view={workers,projects:state.projects,selected:worker.id,paused:paused||(!live&&!playing)}
    Reflect.set(window,'clayCompany',view)
    return ()=>{Reflect.deleteProperty(window,'clayCompany')}
  },[state,frame,worker,live,playing,paused])
  useEffect(()=>{
    meter(0)
    if(engine==='three')return
    function message(e:MessageEvent){
      if(e.origin!==location.origin || e.source!==iframe.current?.contentWindow || e.data?.clayEngine!==engine)return
      if(Number.isFinite(e.data.fps)) meter(Math.round(e.data.fps))
      if(typeof e.data.worker==='string') select(e.data.worker)
    }
    window.addEventListener('message',message)
    return ()=>window.removeEventListener('message',message)
  },[engine])
  useEffect(()=>{Reflect.set(window,'__herdrGameFPS',fps||undefined)},[fps])
  if(!state || !last)return <main className="company"><p role="status">{error||'Connecting to Clay…'}</p><a href="?view=scenes">← Scenes</a></main>
  const {projects,revision,token}=state
  function ask(title:string,detail:string,command:object){
    if(can)setConfirm({title,detail,command,revision,token})
  }
  function move(id:string,project:number){
    if(!can)return
    const person=workers.find(w=>w.id===id)
    if(!person)return
    select(id)
    const group=teamMode?workers.filter(w=>w.team===person.team):[person]
    if(group.every(w=>w.project===project))return
    const command={action:teamMode?'team':'move',worker:id,project}
    if(group.some(busy)){
      report('Stop running jobs and wait for them to finish before moving this group.')
      return
    }
    if(teamMode || group.some(w=>w.ticket)) ask('Move to '+projects[project]+'?',group.map(w=>w.name).join(', ')+'. This clears their current ticket results. No new jobs will start.',command)
    else void send(command)
  }
  function prepare(id:string,recipient:string){
    if(!can)return
    const target=workers.find(w=>w.id===recipient)
    const card=state?.tickets.find(t=>t.id===id)
    if(!target || !card)return
    if(busy(target))return report(target.name+' already has an active job.')
    if(target.project!==card.project)return report('Move '+target.name+' to '+projects[card.project]+' before assigning this ticket.')
    report('')
    select(target.id)
    setTicket(card.id)
    setBase('');setHead('')
  }
  function start(){
    if(!chosen)return
    ask('Start a read-only Codex worker?',worker.name+' · '+worker.role+' · '+chosen.title+'. Uses your local Codex account and plan. The job reads this catalog only. The latest answer stays in local SQLite until the next job, move or roster reset. No edits or posting.',
      {action:'start',worker:worker.id,ticket:chosen.id,base,head})
  }
  function replayAt(i:number){play(false);seek(history[i]?.revision??null)}
  const reviewer=worker?.role==='PR reviewer'
  return <main className="company">
    <header className="co-head">
      <div className="co-brand"><b>Clay <span>/</span> Company</b><a href="?view=gantt">Gantt</a><a href="?view=scenes">Scenes</a></div>
      <div className="co-summary">
        <strong>{running} running</strong><span>{completed} done</span>
        {attention.length>0&&<button onClick={()=>select(attention[0].id)}>{attention.length} need attention</button>}
      </div>
      <div className="co-meta"><span className={online?'ok':''}>{online?streaming?'● Live sync':'● Polling':'○ Offline'}</span>
        <select aria-label="3D renderer" value={engine} onChange={e=>{
          const next=e.target.value as Engine
          const url=new URL(location.href)
          if(next==='three')url.searchParams.delete('engine')
          else url.searchParams.set('engine',next)
          window.history.replaceState(null,'',url)
          setEngine(next)
        }}><option value="three">Three.js</option><option value="godot">Godot</option><option value="unity">Unity Web</option></select>
        <select aria-label="Roster size" value={workers.length||last.workers.length} disabled={!can||!!running}
          onChange={e=>ask('Reset the roster?','Clear current assignments and results. The history stays available.',{action:'size',size:Number(e.target.value)})}>
          {[10,20,50].map(n=><option key={n} value={n}>{n} agents</option>)}</select></div>
    </header>
    {(error || state.storageError || !online) && <section className="co-error" role="alert">
      {!online?'Disconnected · controls locked':state.storageError?'Storage unavailable · only stopping jobs is allowed. Check disk space and restart.':error}
      {error&&<button onClick={()=>report('')}>Dismiss</button>}</section>}
    <div className="co-layout">
      <section className="co-stage">
        <div className="co-viewport">
          <div className="co-overlay"><span>{live?'LIVE':'REPLAY'} · {running} / {state.maxActive} jobs</span>
            <span>{fps||'—'} FPS</span>
            {engine==='three'&&<button onClick={()=>pause(!paused)}>{paused?'Resume motion':'Pause motion'}</button>}</div>
          {engine==='three'? <SceneBoundary><CompanyCity workers={workers} projects={projects} selected={worker?.id??''}
            onWorker={select} onProject={i=>{const w=workers.find(w=>w.project===i);if(w)select(w.id)}}
            onFps={meter} paused={paused||(!live&&!playing)} onDropWorker={can?move:undefined} onDropTicket={can?prepare:undefined}/></SceneBoundary>
            : state.engines[engine]?<iframe ref={iframe} key={engine+state.engines[engine]} title={engine+' Web example'} src={'/engines/'+engine+'/index.html'}/>
            : <p className="notice">No {engine} Web build found. See projects/company-{engine}/README.md.</p>}
          {engine==='unity'&&state.engines.unity==='smoke'&&<span className="co-sample">Unity FPS sample · independent of roster</span>}
        </div>
        <div className="co-projects">{projects.map((p,i)=><button key={i} style={{borderTopColor:accents[i]}}
          disabled={!can||!worker} title={can?'Move '+(teamMode?worker?.team:worker?.name)+' to '+p:undefined} onClick={()=>move(worker.id,i)} onDragOver={e=>e.preventDefault()}
          onDrop={e=>{e.preventDefault();move(e.dataTransfer.getData('text/plain'),i)}}>
          <strong><i style={{background:accents[i]}}/>{p}</strong><span>{workers.filter(w=>w.project===i).length} assigned · {workers.filter(w=>w.project===i&&busy(w)).length} active{can&&worker?.project!==i?' · Move here':''}</span>
        </button>)}</div>
        <div className="co-time">
          <div><b>{!history.length?'No changes in this window':frame?time(frame.at)+' · '+frame.label:'No frame selected'}</b>
          <select aria-label="History window" value={night?'night':'day'} onChange={e=>{
            const overnight=e.target.value==='night'
            setNight(overnight);play(false)
            const windowFrames=replayWindow(state.history,overnight,Date.now())
            seek(overnight&&windowFrames.length?windowFrames[0].revision:null)
          }}>
            <option value="day">Last 24 hours</option><option value="night">Last night · 22–07</option></select></div>
          <div><button disabled={history.length<2} onClick={()=>{if(live||index===history.length-1)seek(history[0].revision);play(!playing)}}>{playing?'Ⅱ Pause':'▶ Replay'}</button>
            <input type="range" aria-label="Event timeline" min={0} max={Math.max(0,history.length-1)} value={Math.max(0,live?history.length-1:index)}
              disabled={!history.length} onChange={e=>replayAt(Number(e.target.value))}/>
            <small>{history.length} events</small><button aria-pressed={live} onClick={()=>{seek(null);play(false);setNight(false)}}>Live</button></div>
        </div>
      </section>
      <aside>
        <div className="co-title"><h2>Roster</h2><label><input type="checkbox" checked={teamMode} disabled={!can} onChange={e=>setTeam(e.target.checked)}/> Move team</label></div>
        <div className="co-list">{workers.map(w=><button key={w.id} draggable={!!can} aria-pressed={w.id===worker.id}
          onClick={()=>{select(w.id);setTicket('')}} onDragStart={e=>{select(w.id);e.dataTransfer.setData('text/plain',w.id)}}>
          <span className="co-avatar" style={{color:accents[w.project]}}>{w.name.slice(0,2)}</span>
          <span><b>{w.name}</b> · {w.role}<small>{w.team} / {projects[w.project]}</small></span>
          <em className={w.status}>{w.status}</em></button>)}</div>
        {worker&&<section className="co-job">
          <h2>{worker.name} <small> / {worker.role}</small></h2>
          {!live||busy(worker)? <p>{worker.ticket??'No assigned ticket'} · {worker.status}</p>:<>
            <label>Clay ticket<select value={chosen?.id??''} onChange={e=>setTicket(e.target.value)} disabled={!can}>
              {tickets.map(t=><option value={t.id} key={t.id}>{t.title}</option>)}</select></label>
            {chosen&&<div className="co-ticket">
              {engine==='three'&&<span draggable={can} onDragStart={e=>{e.dataTransfer.setData(ticketMime,chosen.id);e.dataTransfer.effectAllowed='copy'}}>⠿ Drag ticket to agent</span>}
              <a href={'?view=gantt&ticket='+encodeURIComponent(chosen.id)}>Timeline ↗</a>
            </div>}
            {reviewer&&<div className="co-refs"><input aria-label="Base commit" placeholder="Base commit" value={base} onChange={e=>setBase(e.target.value)}/>
              <input aria-label="Head commit" placeholder="Head commit" value={head} onChange={e=>setHead(e.target.value)}/></div>}
          </>}
          {live&&(busy(worker)?<button className="primary" disabled={!online||pending||!!confirm||worker.status==='stopping'} onClick={()=>void send({action:'stop',worker:worker.id})}>Stop job</button>:
            <button className="primary" disabled={!can||!chosen||running>=state.maxActive||(reviewer&&(!base||!head))} onClick={start}>
              {reviewer?'Review local PR diff':'Run read-only subagent'} ↗</button>)}
          {live&&state.results[worker.id]&&<details open><summary>Last result · {worker.ticket}</summary><pre>{state.results[worker.id]}</pre></details>}
        </section>}
      </aside>
    </div>
    {confirm&&<dialog ref={d=>{if(d&&!d.open)d.showModal()}} onCancel={()=>setConfirm(null)}>
      <h2>{confirm.title}</h2><p>{confirm.detail}</p>
      <button onClick={()=>setConfirm(null)}>Cancel</button>
      <button className="primary" disabled={!online||!live||state.storageError} onClick={()=>{
        if(confirm.revision===revision&&confirm.token===token)void send(confirm.command)
        else report('The team changed. Check the current assignment first.')
        setConfirm(null)
      }}>Confirm</button></dialog>}
  </main>
}
mount(<App/>)
