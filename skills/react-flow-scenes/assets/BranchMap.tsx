import {useEffect, useRef, useState} from 'react'
import {
  Background, Handle, Panel, Position, ReactFlow, useReactFlow,
  type Edge, type Node, type NodeHandle, type NodeProps,
} from '@xyflow/react'
import '@xyflow/react/base.css'
import './branchMap.css'

type Item = {id: string; title: string; detail: string}
type Props = {
  topic: string
  evidence: readonly Item[]
  outcomes: readonly Item[]
  inspected: string | null
  selected: string | null
  locked: boolean
  inspect: (id: string | null) => void
  choose: (id: string) => void
}
type Card = Node<{
  kind: 'input' | 'hub' | 'output'
  title: string
  detail: string
  active: boolean
  disabled: boolean
  pick: () => void
}, 'card'>

function CardView({data, sourcePosition, targetPosition}: NodeProps<Card>) {
  return <div className="bm-card" data-kind={data.kind}>
    {targetPosition && <Handle type="target" position={targetPosition}/>}
    <button className="nodrag nopan" type="button" disabled={data.disabled} onClick={data.pick}
      aria-pressed={data.kind === 'hub' ? undefined : data.active}>
      <strong>{data.title}</strong>
      <span>{data.detail}</span>
    </button>
    {sourcePosition && <Handle type="source" position={sourcePosition}/>}
  </div>
}
const nodeTypes = {card: CardView}
const fit = {padding: {x:'5%', top:'14px', bottom:'56px'}, maxZoom:1.2} as const

function Tools({geometry}: {geometry: string}) {
  const {fitView, zoomIn, zoomOut} = useReactFlow()
  useEffect(() => {
    const frame = requestAnimationFrame(() => void fitView(fit))
    return () => cancelAnimationFrame(frame)
  }, [fitView, geometry])
  return <Panel position="bottom-left" className="bm-tools nopan nodrag">
    <button type="button" aria-label="Zoom out" onClick={() => void zoomOut()}>−</button>
    <button type="button" aria-label="Zoom in" onClick={() => void zoomIn()}>+</button>
    <button type="button" onClick={() => void fitView(fit)}>Fit</button>
  </Panel>
}

// A compact, controlled fan-in / fan-out diagram. The parent owns decisions.
export function BranchMap(props: Props) {
  const {topic, evidence, outcomes, inspected, selected, locked, inspect, choose} = props
  const container = useRef<HTMLDivElement>(null)
  const [[w,h], resize] = useState([0,0])
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const {width,height} = entry.contentRect
      resize([Math.round(width), Math.round(height)])
    })
    observer.observe(container.current!)
    return () => observer.disconnect()
  }, [])
  const portrait = w < h
  const width = portrait ? 120 : 164
  const height = 86
  const nodes: Card[] = []
  const edges: Edge[] = []
  function add(id: string, index: number, count: number, data: Card['data']) {
    const rank = data.kind === 'input' ? 0 : data.kind === 'hub' ? 1 : 2
    const offset = index - (count - 1) / 2
    const position = portrait
      ? {x:offset*(width+12), y:rank*(height+64)}
      : {x:rank*(width+84), y:offset*(height+28)}
    const sourcePosition = rank === 2 ? undefined : portrait ? Position.Bottom : Position.Right
    const targetPosition = rank === 0 ? undefined : portrait ? Position.Top : Position.Left
    const handles: NodeHandle[] = []
    if(sourcePosition) handles.push({type:'source', position:sourcePosition,
      x:portrait ? width/2 : width, y:portrait ? height : height/2})
    if(targetPosition) handles.push({type:'target', position:targetPosition,
      x:portrait ? width/2 : 0, y:portrait ? 0 : height/2})
    nodes.push({id, type:'card', data, width, height, position, sourcePosition, targetPosition,
      handles, style:{pointerEvents:'auto'}})
    if(rank !== 1) edges.push({id:'path:'+id, source:rank === 0 ? id : 'hub',
      target:rank === 0 ? 'hub' : id, className:data.active ? 'bm-path-active' : 'bm-path'})
  }
  evidence.forEach(({id,title,detail},i) => add('input:'+id,i,evidence.length,{
    kind:'input', title, detail, active:inspected === id, disabled:false,
    pick:() => inspect(inspected === id ? null : id),
  }))
  add('hub',0,1,{kind:'hub', title:topic, detail:locked ? 'Under review' : 'Compare options',
    active:false, disabled:false, pick:() => inspect(null)})
  outcomes.forEach(({id,title,detail},i) => add('output:'+id,i,outcomes.length,{
    kind:'output', title, detail, active:selected === id, disabled:locked, pick:() => choose(id),
  }))
  return <div ref={container} className="branch-map" role="region" aria-label={topic}>
    {w > 0 && h > 0 && <ReactFlow key={String(portrait)} nodes={nodes} edges={edges} nodeTypes={nodeTypes}
      nodesDraggable={false} nodesConnectable={false} elementsSelectable={false}
      nodesFocusable={false} edgesFocusable={false} deleteKeyCode={null}
      panOnDrag zoomOnPinch zoomOnScroll={false} preventScrolling={false} fitView fitViewOptions={fit}>
      <Background color="var(--bm-dot)" gap={22}/>
      <Tools geometry={[w,h,evidence.length,outcomes.length].join('/')}/>
    </ReactFlow>}
  </div>
}
