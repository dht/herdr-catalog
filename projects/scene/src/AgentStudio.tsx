import { useEffect, useRef, useState } from 'react'
import { Background, Handle, MarkerType, Position, ReactFlow, type Node, type NodeProps, type ReactFlowInstance } from '@xyflow/react'
import '@xyflow/react/base.css'
import { canLink, destinations, kinds, link, removeStep, restore, routeRequest, storageKey,
  type Graph, type Kind, type Library, type Step } from './studioModel'
import { mount } from './mount'
import './agentStudio.css'

const glyph = {Agent:'✳',Task:'▤',Decision:'◇'}
type Tile = Node<{step:Step},'step'>
function StepTile({data:{step}}:NodeProps<Tile>) {
  return <div className="as-tile" data-kind={step.kind}>
    <Handle position={Position.Left} type="target"/>
    <small><i>{glyph[step.kind]}</i>{step.kind}</small>
    <strong>{step.title || step.kind}</strong>
    <p>{step.brief || 'Add instructions'}</p>
    <Handle position={Position.Right} type="source"/>
  </div>
}
const types = {step: StepTile}
const themeKey='scratchpad.color-scheme'
function load() {
  try { return {library:restore(localStorage.getItem(storageKey)), temporary:false} }
  catch { return {library:restore(null), temporary:true} }
}
function Advice({graph,step}:{graph:Graph;step:Step}) {
  const request=routeRequest(graph,step)
  const [reply,setReply]=useState('')
  const [waiting,setWaiting]=useState(false)
  async function ask() {
    setWaiting(true)
    try {
      const res=await fetch('/api/flow/route',{method:'POST',headers:{'Content-Type':'application/json','X-Clay-Route':'1'},
        body:JSON.stringify(request),signal:AbortSignal.timeout(30000)})
      const data=await res.json()
      const next=request.options.find(o=>o.id===data.target)
      if (!res.ok || typeof data.reason!=='string' || (!next && data.target!==null)) setReply(data.error || 'No recommendation available.')
      else setReply((next?.label ?? 'Human review')+' — '+data.reason)
    } catch { setReply('Routing unavailable. Choose a handoff manually.') }
    finally { setWaiting(false) }
  }
  return <details className="as-advice"><summary>Ask OpenAI</summary>
    <p>Sends this step’s type, name and instructions plus direct destinations’ labels, types and names to OpenAI. May cost credits. You choose the next step.</p>
    {request.options.length>12 ? <p>Choose manually for more than 12 destinations.</p> :
      <button disabled={waiting} onClick={ask}>{waiting?'Checking…':'Request recommendation'}</button>}
    <p role="status">{reply}</p>
  </details>
}
function Studio() {
  const [initial]=useState(load)
  const [library,save]=useState<Library>(initial.library)
  const [temporary,warn]=useState(initial.temporary)
  const [dark,theme]=useState(()=>{
    try { const value=localStorage.getItem(themeKey); if(value) return value==='dark' } catch {}
    return matchMedia('(prefers-color-scheme:dark)').matches
  })
  const g=library.graphs.find(graph=>graph.id===library.active)!
  const [trail,walk]=useState<string[]>(()=>g.nodes.slice(0,1).map(n=>n.id))
  const current=g.nodes.find(n=>n.id===trail.at(-1))
  const outgoing=current?destinations(g,current.id):[]
  const flow=useRef<ReactFlowInstance<Tile>|null>(null)
  const title=useRef<HTMLInputElement>(null)
  const name=useRef<HTMLInputElement>(null)
  const duration=matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 240
  useEffect(()=>{
    if(!temporary) try {localStorage.setItem(storageKey,JSON.stringify(library))} catch {warn(true)}
  },[library,temporary])
  function update(graph:Graph) {
    save({...library,graphs:library.graphs.map(item=>item===g?graph:item)})
  }
  function edit(data:Partial<Step>) {
    update({...g,nodes:g.nodes.map(n=>n===current?{...n,...data}:n)})
  }
  function jump(id:string, next=[id]) {
    const step=g.nodes.find(n=>n.id===id)
    if(!step) return
    walk(next)
    void flow.current?.setCenter(step.position.x+108,step.position.y+65,{zoom:1,duration})
  }
  function activate(graph:Graph,graphs=library.graphs) {
    save({active:graph.id,graphs})
    walk(graph.nodes.slice(0,1).map(n=>n.id))
  }
  function create() {
    const graph={id:crypto.randomUUID(), name:'Flow '+(library.graphs.length+1),nodes:[],edges:[]}
    activate(graph,[...library.graphs,graph])
    requestAnimationFrame(()=>name.current?.select())
  }
  function add(kind:Kind) {
    const x=current?current.position.x+300:0
    let y=current?.position.y??0
    while(g.nodes.some(n=>Math.abs(n.position.x-x)<236 && Math.abs(n.position.y-y)<146)) y+=174
    const step={id:crypto.randomUUID(),kind,title:'New '+kind.toLowerCase(),brief:'',position:{x,y}}
    const graph={...g,nodes:[...g.nodes,step]}
    update(current?link(graph,current.id,step.id):graph)
    walk([...trail,step.id])
    void flow.current?.setCenter(x+108,y+65,{zoom:1,duration})
    requestAnimationFrame(()=>title.current?.select())
  }
  const nodes:Tile[]=g.nodes.map(step=>({id:step.id,type:'step',position:step.position,data:{step},
    width:216,height:130,selected:current===step,ariaLabel:step.kind+' '+step.title,
    handles:[{type:'source',position:Position.Right,x:216,y:65},{type:'target',position:Position.Left,x:0,y:65}]}))
  const edges=g.edges.map(({source,target,label})=>{
    const active=current?.id===source
    const color=active?'var(--accent)':'var(--path)'
    return {id:source+':'+target,source,target,label,animated:active,
      markerEnd:{type:MarkerType.ArrowClosed,color},style:{stroke:color,strokeWidth:2},
      labelStyle:{fill:'var(--text)',fontSize:12,fontWeight:600},labelBgStyle:{fill:'var(--panel)'},labelBgBorderRadius:5}
  })

  return <main className="as" data-theme={dark?'dark':'light'}>
    <header>
      <a href="?view=scenes">← Scenes</a><h1>Agent studio</h1>
      <select aria-label="Switch flow" value={g.id} onChange={e=>activate(library.graphs.find(item=>item.id===e.target.value)!)}>
        {library.graphs.map(graph=><option key={graph.id} value={graph.id}>{graph.name||'Untitled'}</option>)}
      </select>
      <button className="as-primary" onClick={create}>+ New flow</button>
      <span role="status">{temporary?'Storage unavailable · unsaved':'Local draft · autosave'}</span>
      <a href="?view=flow">Atlas demo ↗</a>
      <button aria-label="Dark mode" aria-pressed={dark} onClick={()=>{
        theme(!dark); try {localStorage.setItem(themeKey,dark?'light':'dark')} catch {}
      }}>{dark?'☼':'☽'}</button>
    </header>
    <section>
      <div className="as-main">
        <div className="as-tools">
          <input ref={name} aria-label="Flow name" placeholder="Untitled" maxLength={80} value={g.name}
            onChange={e=>update({...g,name:e.target.value})}/>
          {kinds.map(kind=><button key={kind} data-kind={kind} onClick={()=>add(kind)}
            aria-label={'Add '+kind} title={current?'Add after '+current.title:'Add a standalone step'}><i>{glyph[kind]}</i>{kind} +</button>)}
        </div>
        <div className="as-canvas">
          <ReactFlow<Tile> key={g.id} nodes={nodes} edges={edges} nodeTypes={types} fitView fitViewOptions={{maxZoom:1.05,padding:.12}}
            onInit={instance=>{flow.current=instance}} minZoom={.13} maxZoom={2} deleteKeyCode={null}
            multiSelectionKeyCode={null} onPaneClick={()=>walk([])} onNodeClick={(_,n)=>walk([n.id])}
            onNodesChange={changes=>{
              const moved=changes.applyTo(nodes)
              if(moved.some(n=>n.position.x!==n.data.step.position.x || n.position.y!==n.data.step.position.y))
                update({...g,nodes:moved.map(n=>({...n.data.step,position:n.position}))})
            }}
            isValidConnection={c=>canLink(g,c.source,c.target)} onConnect={c=>{update(link(g,c.source,c.target));walk([c.source])}}>
            <Background color="var(--dots)" gap={22} size={1.1}/>
          </ReactFlow>
          {!g.nodes.length && <div className="as-empty"><strong>Start with an agent</strong><p>Give it a role, then add a task or a decision.</p><button className="as-primary" onClick={()=>add('Agent')}>Add first agent</button></div>}
          <div className="as-zoom">
            <button aria-label="Zoom out" onClick={()=>void flow.current?.zoomOut()}>−</button>
            <button aria-label="Zoom in" onClick={()=>void flow.current?.zoomIn()}>+</button>
            <button onClick={()=>void flow.current?.fitView({duration,padding:.12})}>Fit</button>
          </div>
        </div>
        <footer><b>{g.nodes.filter(n=>n.kind==='Agent').length} agents · {g.edges.length} handoffs</b>
          <span>{current?'Add after selection or drag between ports. Click the canvas to start a separate path.':'Select a step to edit its handoffs.'}</span></footer>
      </div>
      <aside>
        <div className="as-nav">
          <select aria-label="Jump to step" value={current?.id??''} onChange={e=>jump(e.target.value)}>
            <option value="" disabled>Jump to a step</option>
            {g.nodes.map(n=><option key={n.id} value={n.id}>{n.kind} · {n.title}</option>)}
          </select>
          <button disabled={trail.length<2} onClick={()=>jump(trail.at(-2)!,trail.slice(0,-1))}>← Back</button>
        </div>
        {current ? <>
          <small data-kind={current.kind}><i>{glyph[current.kind]}</i>{current.kind}</small>
          <label>Name<input ref={title} maxLength={80} value={current.title} onChange={e=>edit({title:e.target.value})}/></label>
          <label>{current.kind==='Agent'?'Role and instructions':current.kind==='Task'?'Definition of done':'Decision criteria'}
            <textarea rows={4} maxLength={1600} value={current.brief} onChange={e=>edit({brief:e.target.value})}/></label>
          <h2>Handoffs · {outgoing.length}</h2>
          {outgoing.map(({edge,step})=><div className="as-route" key={step.id}>
            <input aria-label={'Condition for '+step.title} value={edge.label} maxLength={60} placeholder="When…"
              onChange={e=>update({...g,edges:g.edges.map(item=>item===edge?{...item,label:e.target.value}:item)})}/>
            <button aria-label={'Unlink '+step.title} onClick={()=>update({...g,edges:g.edges.filter(item=>item!==edge)})}>×</button>
            <button data-kind={step.kind} onClick={()=>jump(step.id,[...trail,step.id])}><i>{glyph[step.kind]}</i>{step.title||step.kind} →</button>
          </div>)}
          <select aria-label="Connect to step" value="" onChange={e=>update(link(g,current.id,e.target.value))}>
            <option value="" disabled>+ Connect to existing step</option>
            {g.nodes.filter(n=>canLink(g,current.id,n.id)).map(n=><option key={n.id} value={n.id}>{n.title||n.kind}</option>)}
          </select>
          {outgoing.length>0 && <Advice key={g.id+current.id+JSON.stringify(routeRequest(g,current))} graph={g} step={current}/>}
          <button className="as-remove" onClick={()=>{if(confirm('Remove this step and its handoffs?')){update(removeStep(g,current.id));walk([])}}}>Remove step</button>
        </> : <p>Pick a card or add a step. Follow its handoffs to rehearse the route. This editor never starts agents.</p>}
      </aside>
    </section>
  </main>
}
mount(<Studio/>)
