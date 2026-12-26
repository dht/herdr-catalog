import { useEffect, useMemo, useState } from 'react'
import { mount } from './mount'
import { Canvas } from '@react-three/fiber'
import { SceneMeter } from './SceneMeter'
import { Network } from './Network'
import { atFrame, branch, history, last, palette, sample, typeLabel, type Item } from './graphData'
import './graph.css'

function Inspector({nodes, current, select}: {nodes: Item[]; current?: Item; select:(id?:string)=>void}) {
  const parent = nodes.find(n=>n.id===current?.parent)
  const family = branch(nodes, current?.id)
  const tickets = family.filter(n=>n.type==='Ticket')
  const done = tickets.filter(t=>t.status==='done').length
  const attention = family.filter(n=>n.type==='Attention' && n.status==='open' && n!==current)
  const children = family.filter(n=>n.parent===current?.id && !attention.includes(n))
  const row = (n:Item) => <button className="row" key={n.id} onClick={()=>select(n.id)}>
    <i style={{background:palette[n.type]}}/><span>{n.title}</span>
    <small>{n.kind || n.status || typeLabel(n.type)}</small><b>›</b>
  </button>
  return <aside>
    {current && <button className="back" onClick={()=>select(parent?.id)}>← {parent?.title ?? 'Overview'}</button>}
    <section aria-live="polite">
      <small>{current ? typeLabel(current.type) : 'Overview'}{current?.status && ' · '+current.status}</small>
      <h2>{current?.title ?? 'All epics'}</h2>
      {tickets.length>0 && <><p>{done} of {tickets.length} tickets done</p>
        <progress value={done} max={tickets.length} aria-label="Completed tickets"/></>}
    </section>
    {current?.doneWhen && <section><h3>Done when</h3><p>{current.doneWhen}</p>
      <h3>Next step</h3><p>{current.next}</p></section>}
    {current?.type === 'Attention' && current.kind && <section><h3>{current.kind}</h3><p>Linked to {parent?.title}</p>
      {parent?.next && <p>{parent.next}</p>}</section>}
    {attention.length>0 && <section className="attention"><h3>Needs attention · {attention.length}</h3>{attention.map(row)}</section>}
    {children.length>0 && <section><h3>{current ? 'Connected work' : 'Epics'}</h3>{children.map(row)}</section>}
    {last>0 && <p className="hint">Replay shows when nodes appeared. Status and progress use current values.</p>}
  </aside>
}

function Graph() {
  const [frame,setFrame] = useState(last)
  const [playing,setPlaying] = useState(false)
  const [id,setId] = useState<string>()
  const [reset,setReset] = useState(0)
  const nodes = useMemo(()=>atFrame(frame),[frame])
  const current = nodes.find(n=>n.id===id)
  const select = (next?:string)=>{setPlaying(false); setId(next)}
  useEffect(()=>{
    if (!playing) return
    if (frame>=last) {setPlaying(false);return}
    const timer = setTimeout(()=>setFrame(frame+1),1700)
    return ()=>clearTimeout(timer)
  },[frame,playing])
  const date = (i:number)=>new Date(history[i].at+'T00:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric'})
  const toggle = ()=>{
    if (frame===last) {setFrame(0); setId(undefined)}
    setPlaying(!playing)
  }
  return <main>
    <header>
      <h1><svg width="29" height="29" viewBox="0 0 32 32" aria-hidden>
        <path d="M6 24L15 6L26 20Z" fill="none" stroke="#ad96c4" strokeWidth="2"/>
        <circle cx="6" cy="24" r="5" fill="#5ce7bb"/><circle cx="15" cy="6" r="6" fill="#d0a3ff"/>
        <circle cx="26" cy="20" r="5" fill="#67caff"/></svg>Work graph</h1>
      {sample && <span className="sample">Sample data</span>}<a href="./">Manhattan ↗</a>
    </header>
    <div className="workspace">
      <div className="visual">
        <div className="legend">{Object.entries(palette).map(([k,c])=><span key={k}><i style={{background:c}}/>{typeLabel(k)}</span>)}</div>
        <div className="plot">
          <Canvas key={reset} orthographic frameloop="demand" dpr={[1,2]}
            camera={{position:[0,0,500],zoom:1,near:0.1,far:1200}}
            onPointerMissed={()=>select()} fallback={<p>This graph needs WebGL 2.</p>}>
            <SceneMeter/>
            <Network nodes={nodes} selected={current?.id} select={select}/>
          </Canvas>
        </div>
        <div className="tools"><span>Drag to pan · Scroll to zoom</span><button onClick={()=>setReset(reset+1)}>Fit graph</button></div>
        <section className="timeline" aria-label="Evolution timeline">
          {last>0 && <><button className="play" onClick={toggle}>{playing?'Ⅱ Pause':frame===last?'↻ Replay':'▶ Play'}</button>
          <div className="track">
            <input type="range" min={0} max={last} value={frame} aria-label="Replay date" aria-valuetext={date(frame)}
              onChange={e=>{setPlaying(false);setFrame(Number(e.target.value));setId(undefined)}}/>
            <div>{history.map((d,i)=><button key={d.at+i} aria-pressed={frame===i}
              onClick={()=>{setPlaying(false);setFrame(i);setId(undefined)}}>{date(i)}</button>)}</div>
          </div>
          </>}
          <div className="date"><strong>{history[frame] ? date(frame) : 'Current view'}</strong><span>{nodes.length} nodes</span></div>
        </section>
      </div>
      <Inspector nodes={nodes} current={current} select={select}/>
    </div>
  </main>
}

mount(<Graph/>)
