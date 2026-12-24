import { useEffect, useMemo, useReducer, useRef, useState, type Dispatch } from 'react'
import {
  Background, Handle, Position, ReactFlow, useReactFlow, useViewport,
  type Edge, type Node, type NodeHandle, type NodeProps,
} from '@xyflow/react'
import '@xyflow/react/base.css'
import { atlasId, flowReducer, initialFlow, metrics, options, type Choice, type FlowState } from './flowModel'
import { mount } from './mount'
import './decisionFlow.css'

const paths = {
  back: 'M19 12H5m7-7-7 7 7 7',
  next: 'M5 12h14m-7-7 7 7-7 7',
  flow: 'M12 3 3 12l9 9 9-9-9-9ZM12 7v10M7 12h10',
  trend: 'M3 18l6-7 4 3 8-9m-7 0h7v7',
  pulse: 'M2 12h5l3-9 4 18 3-9h5',
  support: 'M4 16v-5a8 8 0 1 1 16 0v5m-16 0h4v-5H4m16 0h-4v5h4q0 5-8 5',
  hold: 'M8 5v14m8-14v14',
  pilot: 'M12 3a9 9 0 1 0 9 9M12 3v9h9a9 9 0 0 0-9-9Z',
  launch: 'M5 19 19 5M7 5h12v12',
  check: 'M4 12l5 5L20 6',
  reset: 'M4 10a8 8 0 1 1 1 7M4 4v6h6',
  sun: 'M12 3v1m0 16v1M3 12h1m16 0h1M6 6l1 1m10 10 1 1M6 18l1-1M17 7l1-1M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0Z',
  moon: 'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z',
  fit: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  plus: 'M5 12h14m-7-7v14',
  minus: 'M5 12h14',
}
function Icon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}

const choices = Object.keys(options) as Choice[]
const symbols = ['trend', 'pulse', 'support'] as const
const labels = ['vs. control', '24 h success', 'more requests']
type Card = Node<{
  metric?: number
  branch?: Choice
  active: boolean
  locked: boolean
  label: string
  select: () => void
}, 'atlas'>

function AtlasCard({ data, sourcePosition, targetPosition }: NodeProps<Card>) {
  const { metric, branch, active, locked, label, select } = data
  const kind = metric !== undefined ? 'metric' : branch ? 'branch' : 'hub'
  return <div className={'df-card df-' + kind + (active ? ' df-active' : '')} data-color={branch ?? symbols[metric ?? -1]}>
    {kind !== 'metric' && <Handle type="target" position={targetPosition!} />}
    <button type="button" className="nodrag nopan" onClick={select}
      disabled={!!branch && locked} aria-pressed={kind === 'hub' ? undefined : active}
      data-testid={'flow-node-' + (branch ?? (metric === undefined ? 'hub' : 'metric-' + metric))}>
      {metric !== undefined ? <>
        <span className="df-line"><i><Icon name={symbols[metric]} /></i>{metrics[metric].label}</span>
        <strong>{metrics[metric].value}</strong>
        <small>{labels[metric]}</small>
      </> : branch ? <>
        <span className="df-line"><i><Icon name={branch} /></i>{options[branch].title}
          {active && <Icon name="check" />}</span>
        <span className="df-volume" aria-hidden="true">
          {Array.from({length:10}, (_, i) => <b key={i} className={i*10 < options[branch].exposure ? 'filled' : ''} />)}
        </span>
        <small>{options[branch].exposure}% of visitors</small>
      </> : <>
        <span className="df-emblem"><Icon name={locked && active ? 'check' : 'flow'} /></span>
        <strong>Atlas checkout</strong>
        <small>{label}</small>
      </>}
    </button>
    {kind !== 'branch' && <Handle type="source" position={sourcePosition!} />}
  </div>
}
const nodeTypes = { atlas: AtlasCard }

// Explicit dimensions make the first fit independent of font loading. Portrait
// layouts rotate the ports and redraw the paths instead of shrinking the text.
function layout(id: string, index: number, mobile: boolean, data: Card['data']): Card {
  const hub = id === 'hub'
  const width = mobile ? hub ? 172 : 116 : hub ? 192 : 188
  const height = mobile ? hub ? 112 : 96 : hub ? 180 : 126
  const position = mobile
    ? { x: hub ? 99 : index * 127, y: hub ? 160 : data.branch ? 336 : 0 }
    : { x: hub ? 302 : data.branch ? 608 : 0, y: hub ? 135 : index * 162 }
  const sourcePosition = mobile ? Position.Bottom : Position.Right
  const targetPosition = mobile ? Position.Top : Position.Left
  const handles: NodeHandle[] = []
  if (!data.branch) handles.push({ type:'source', position: sourcePosition,
    x: mobile ? width/2 : width, y: mobile ? height : height/2 })
  if (data.metric === undefined) handles.push({ type:'target', position: targetPosition,
    x: mobile ? width/2 : 0, y: mobile ? 0 : height/2 })
  // Non-draggable, non-selectable nodes default to pointer-events:none.
  // Keep diagram buttons accessible by mouse and touch as well as keyboard.
  return { id, type: 'atlas', data, width, height, position, handles, sourcePosition, targetPosition,
    style: { pointerEvents: 'auto' } }
}

const fit = { padding: { x: '5%', top: '18px', bottom: '65px' }, maxZoom: 1.3 } as const
function CanvasTools() {
  const { zoomIn, zoomOut, fitView } = useReactFlow()
  const { zoom } = useViewport()
  useEffect(() => {
    let frame = 0
    const resize = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => void fitView(fit))
    }
    window.addEventListener('resize', resize)
    return () => { cancelAnimationFrame(frame); window.removeEventListener('resize', resize) }
  }, [fitView])
  return <div className="df-tools nodrag nopan">
    <button aria-label="Zoom out" onClick={() => void zoomOut()}><Icon name="minus"/></button>
    <span>{Math.round(zoom * 100)}%</span>
    <button aria-label="Zoom in" onClick={() => void zoomIn()}><Icon name="plus"/></button>
    <button aria-label="Fit diagram" title="Fit diagram" onClick={() => void fitView(fit)}><Icon name="fit"/></button>
  </div>
}

type MapProps = {
  state: FlowState
  metric: number | null
  inspect: Dispatch<number | null>
  choose: (choice: Choice) => void
}
function Diagram({ state, metric, inspect, choose }: MapProps) {
  const [width, setWidth] = useState(window.innerWidth)
  const mobile = width < 650
  const stacked = width <= 950
  useEffect(() => {
    const update = () => setWidth(window.innerWidth)
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  const { choice, stage } = state
  const nodes = [
    ...metrics.map((_, index) => layout('metric-' + index, index, mobile, {
      metric:index, active:metric === index, locked:false, label:'', select:() => inspect(metric === index ? null : index),
    })),
    layout('hub', 0, mobile, {
      active:stage === 'confirmed', locked:stage !== 'select', label:stage === 'confirmed'
        ? state.record.answer + ' confirmed' : stage === 'review' ? 'Under review' : 'Your decision', select:() => inspect(null),
    }),
    ...choices.map((branch, i) => layout(branch, i, mobile, {
      branch, active:branch === choice, locked:stage !== 'select', label:'', select:() => choose(branch),
    })),
  ]
  const edges = useMemo<Edge[]>(() => {
    const edge = (source:string, target:string, style:string):Edge => ({
      id: source + '-' + target, source, target, className: 'df-link ' + style,
    })
    return [
      ...metrics.map((_, i) => edge('metric-' + i, 'hub', 'df-evidence-' + i + (metric === null || metric === i ? ' traced' : ''))),
      ...choices.map(branch => edge('hub', branch, branch === choice ? 'traced df-taken' : 'df-unused')),
    ]
  }, [metric, choice])
  return <div className="df-canvas" data-stage={stage} role="region" aria-label="Atlas checkout decision diagram">
    <ReactFlow key={String(mobile)} nodes={nodes} edges={edges} nodeTypes={nodeTypes}
      nodesDraggable={false} nodesConnectable={false} nodesFocusable={false} elementsSelectable={false}
      edgesFocusable={false} deleteKeyCode={null} panOnDrag zoomOnPinch zoomOnScroll={!stacked} preventScrolling={!stacked}
      minZoom={.32} maxZoom={2} fitView fitViewOptions={fit}>
      <Background gap={22} size={1.1} color="var(--df-dots)" />
      <CanvasTools/>
    </ReactFlow>
  </div>
}

const scheme = 'scratchpad.color-scheme'
function initialDark() {
  try {
    const saved = localStorage.getItem(scheme)
    if (saved === 'dark' || saved === 'light') return saved === 'dark'
  } catch { /* Local storage can be disabled. */ }
  return matchMedia('(prefers-color-scheme: dark)').matches
}

function DecisionFlow() {
  const [state, dispatch] = useReducer(flowReducer, initialFlow)
  const [metric, inspect] = useState<number | null>(null)
  const [dark, setDark] = useState(initialDark)
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === scheme || event.key === null) setDark(initialDark())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  const heading = useRef<HTMLHeadingElement>(null)
  const { choice, stage, record } = state
  const selected = choice && options[choice]
  const detail = metric === null ? null : metrics[metric]
  const done = stage === 'confirmed'
  const choose = (choice: Choice) => { inspect(null); dispatch({type:'choose', choice}) }
  function jumpToDecision() {
    inspect(null)
    heading.current?.focus({preventScroll:true})
    heading.current?.scrollIntoView?.({block:'start'})
  }
  function chooseOnMap(choice: Choice) {
    choose(choice)
    if (window.innerWidth <= 950) jumpToDecision()
  }
  const reset = () => { inspect(null); dispatch({ type:'reset' }) }
  const previous = useRef({ stage, metric })
  useEffect(() => {
    if (previous.current.stage !== stage || previous.current.metric !== metric) {
      heading.current?.focus({ preventScroll: true })
      heading.current?.scrollIntoView?.({block:'nearest'})
      previous.current = {stage, metric}
    }
  }, [stage, metric])

  return <main className="df" data-theme={dark ? 'dark' : 'light'}>
    <header className="df-top">
      <a href="?view=scenes"><Icon name="back"/>Scenes</a>
      <h1>Decision flow</h1>
      <span className="df-demo">Simulation</span>
      <a href="?view=studio">Agent studio ↗</a>
      <button aria-label="Dark mode" aria-pressed={dark} title="Toggle theme" onClick={()=>{
        setDark(!dark)
        try { localStorage.setItem(scheme, dark ? 'light' : 'dark') } catch { /* Keep the session preference. */ }
      }}><Icon name={dark ? 'sun':'moon'}/></button>
    </header>
    <div className="df-body">
      <section className="df-map">
        <div className="df-map-head">
          <div><span className="df-eyebrow">Release review</span><h2>Atlas checkout</h2></div>
          <div className="df-actions">
            <button className="df-jump" onClick={jumpToDecision}>Decision <span aria-hidden="true">↓</span></button>
            <button onClick={reset} data-testid="flow-reset" aria-label="Reset"><Icon name="reset"/><span>Reset</span></button>
          </div>
        </div>
        <Diagram state={state} metric={metric} inspect={inspect} choose={chooseOnMap}/>
        <div className="df-legend">
          <span>Evidence</span><span>Human decision</span><span>Outcomes</span>
        </div>
      </section>
      <aside aria-label="Decision details">
        <div className="df-progress" aria-label={'Step ' + (done ? 3 : stage === 'review' ? 2 : 1) + ' of 3'}>
          {['Choose','Review','Result'].map((step,i) => <span key={step}
            aria-current={i === (done ? 2 : stage === 'review' ? 1 : 0) ? 'step' : undefined}>{step}</span>)}
        </div>
        <h2 ref={heading} tabIndex={-1}>{detail ? detail.label : done ? record.answer + ' confirmed'
          : stage === 'review' ? 'Review ' + selected?.title : record.title}</h2>
        {detail ? <>
          <div className="df-detail" data-testid="flow-evidence"><strong>{detail.value}</strong><p>{detail.detail}</p></div>
          <button className="df-secondary" onClick={()=>inspect(null)}><Icon name="back"/>Back to decision</button>
        </> : stage === 'select' ? <>
          <p>Inspect the trial results on the map, then choose a release plan.</p>
          <div className="df-options" role="group" aria-label="Release plan">
            {choices.map(branch => <button key={branch} data-testid={'flow-choice-' + branch}
              aria-pressed={choice === branch} onClick={() => choose(branch)}>
              <i><Icon name={branch}/></i>
              <span><b>{options[branch].title}</b><small>{options[branch].description}</small></span>
              <span className="df-radio">{choice === branch && <Icon name="check"/>}</span>
            </button>)}
          </div>
          <p className="df-consequence" aria-live="polite">{selected?.outcome ?? 'This example uses fictional results. Your choice stays in this tab.'}</p>
          <button className="df-primary" data-testid="flow-review" disabled={!choice}
            onClick={()=>dispatch({type:'review'})}>Review decision <Icon name="next"/></button>
        </> : selected && <>
          <div className="df-detail"><strong>{selected.exposure}%</strong><span>of visitors</span><p>{selected.outcome}</p></div>
          <h3>{done ? 'Simulated next steps' : 'What would happen'}</h3>
          <ol>{selected.next.map(step => <li key={step}>{step}</li>)}</ol>
          {done ? <>
            <p role="status">Simulation complete. No live traffic changed.</p>
            <button className="df-primary" onClick={reset}><Icon name="reset"/>Try another path</button>
          </> : <>
            <button className="df-primary" data-testid="flow-confirm" onClick={() => choice && dispatch({type:'confirm',choice})}>
              Confirm simulation<Icon name="check"/>
            </button>
            <button className="df-secondary" data-testid="flow-edit" onClick={()=>dispatch({type:'edit'})}>Change choice</button>
          </>}
        </>}
        <a className="df-related" href={'?view=openui&id=' + atlasId}>Open a fresh copy in OpenUI <Icon name="launch"/></a>
      </aside>
    </div>
  </main>
}
mount(<DecisionFlow/>)
