import { createContext, useContext, useId, useRef, useState } from 'react'
import { createLibrary, defineComponent, Renderer } from '@openuidev/react-lang'
import { z } from 'zod/v4'

export type Metric = { label: string; value: string }
export type Point = { label: string; value: number }
export type Evidence = { metrics?: Metric[]; chart?: Point[] }
export type Prompt = { kind:'approval'|'choice'|'text'; options?:string[]; suggestion?:string }

export function MetricTile({label, value}: Metric) {
  return <div className="du-metric"><dt>{label}</dt><dd>{value}</dd></div>
}

export function MetricStrip({metrics}: {metrics:Metric[]}) {
  return <dl className="du-metrics">{metrics.map((item,i)=><MetricTile key={i} {...item}/>)}</dl>
}

export function Chart({points}: {points:Point[]}) {
  const [mode,setMode]=useState<'Bars'|'Line'>('Bars')
  const [hover,setHover]=useState<number>()
  const id=useId()
  if (!points.length) return null
  const scale=Math.max(...points.map(p=>Math.abs(p.value))) || 1
  const values=points.map(p=>p.value/scale)
  const hi=Math.max(0,...values), lo=Math.min(0,...values)
  const y=(value:number)=>116-(value-lo)/(hi-lo||1)*100
  const base=y(0), step=Math.max(60,540/points.length)
  const x=(i:number)=>(i+.5)*step
  const width=step*points.length
  const line=values.map((v,i)=>(i?'L':'M')+x(i)+' '+y(v)).join(' ')
  const focus=hover===undefined ? undefined : points[hover]
  return <figure className="du-chart">
    <figcaption><span>{focus ? focus.label+' · '+focus.value : 'Comparison'}</span>
      <span className="du-switch" role="group" aria-label="Chart style">
        {(['Bars','Line'] as const).map(style=><button key={style} type="button"
          aria-pressed={style===mode} onClick={()=>setMode(style)}>{style}</button>)}
      </span>
    </figcaption>
    <div className="du-scroll">
      <svg viewBox={'0 0 '+width+' 144'} style={{minWidth:Math.max(points.length*60,320)}} aria-hidden="true">
        <defs><linearGradient id={id} x2="0%" y2="100%">
          <stop stopColor="currentColor" stopOpacity=".25"/><stop offset="1" stopColor="currentColor" stopOpacity=".02"/>
        </linearGradient></defs>
        {[16,41,66,91,116].map(n=><line key={n} x2={width} y1={n} y2={n} stroke="#e8e7ef" strokeDasharray="3 4"/>)}
        <line x2={width} y1={base} y2={base} stroke="#c7c4da" />
        {mode==='Line' && <g><path d={line+' L'+x(values.length-1)+' '+base+' L'+x(0)+' '+base+'Z'} fill={'url(#'+id+')'}/>
          <path className="du-trace" d={line} pathLength={1} fill="none" stroke="currentColor" strokeWidth="3"/></g>}
        {points.map((p,i)=>{
          const top=y(values[i]), w=Math.min(step*.56,60)
          return <g key={i} transform={'translate('+x(i)+' 0)'} onPointerEnter={()=>setHover(i)} onPointerLeave={()=>setHover(undefined)}>
            <title>{p.label+' · '+p.value}</title>
            <rect x={-step/2} width={step} height="144" fill="transparent"/>
            {mode==='Bars' ? <rect className="du-rise" x={-w/2} y={Math.min(base,top)} rx="4" width={w}
              height={Math.max(Math.abs(base-top),1)} fill={hover===i?'#33218b':'currentColor'}
              style={{transformOrigin:'0 '+base+'px',animationDelay:i*18+'ms'}}/>
              : <circle cy={top} r={hover===i?6:4} fill="white" stroke="currentColor" strokeWidth="2.5"/>}
            <text y={top+(p.value<0?13:-7)}>{Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(p.value)}</text>
            <text y={142}>{p.label.length>step/7?p.label.slice(0,Math.floor(step/7)-1)+'…':p.label}</text>
          </g>
        })}
      </svg>
    </div>
    <details><summary>View data</summary><table><tbody>{points.map(({label,value},i)=>
      <tr key={i}><th scope="row">{label}</th><td>{value}</td></tr>)}</tbody></table></details>
  </figure>
}

// Renderer programs contain only catalog names. Request values never become OpenUI source.
const Data=createContext<Evidence>({})
function MetricsView(){
  return <MetricStrip metrics={useContext(Data).metrics??[]}/>
}
function ChartView(){
  return <Chart points={useContext(Data).chart??[]}/>
}
const Metrics=defineComponent({name:'Metrics',description:'Evidence summary',props:z.object({}),component:MetricsView})
const Comparison=defineComponent({name:'Comparison',description:'Bar or line chart',props:z.object({}),component:ChartView})
const EvidencePanel=defineComponent({
  name:'EvidencePanel',description:'Read-only decision evidence',
  props:z.object({items:z.array(z.union([Metrics.ref,Comparison.ref]))}),
  component:({props,renderNode})=><div className="du-panel">{renderNode(props.items)}</div>,
})
export const library=createLibrary({components:[EvidencePanel,Metrics,Comparison],root:'EvidencePanel'})

export function DecisionEvidence({evidence}: {evidence:Evidence}) {
  const metrics=!!evidence.metrics?.length, chart=!!evidence.chart?.length
  if(!metrics && !chart) return null
  const source=metrics && chart?'root = EvidencePanel([Metrics(), Comparison()])':
    metrics?'root = EvidencePanel([Metrics()])':'root = EvidencePanel([Comparison()])'
  return <Data.Provider value={evidence}>
    <Renderer library={library} response={source} isStreaming={false} publishObservability={false} />
  </Data.Provider>
}

export function Choice({option,active,name,onSelect}: {option:string;active:boolean;name:string;onSelect:()=>void}) {
  return <label className="du-option"><input type="radio" name={name} checked={active} onChange={onSelect}/>{option}</label>
}

// The host owns drafts, submission, authorization and any other side effects.
export function DecisionInput({kind,options,suggestion,value,onChange,disabled}:Prompt & {
  value:string; onChange:(value:string)=>void; disabled?:boolean
}) {
  const name=useId()
  const editor=useRef<HTMLTextAreaElement>(null)
  const available=kind==='text' && !value && !disabled && !!suggestion?.trim()
  const accept=()=>{
    if(!available || !suggestion || editor.current?.value!=='')return false
    onChange(suggestion)
    editor.current.focus()
    return true
  }
  return <fieldset className="du-input" disabled={disabled}>
    <legend>{kind==='text'?'Your reply':kind==='approval'?'Your decision':'Choose one option'}</legend>
    {kind==='text'?<>
      <textarea id={name} ref={editor} aria-label="Your reply" dir="auto" rows={4} value={value}
        placeholder={suggestion || 'Write your reply…'} aria-describedby={available?name+'-hint':undefined}
        onKeyDown={e=>{
          if(e.key==='Tab' && !e.shiftKey && !e.metaKey && !e.altKey && !e.ctrlKey &&
            !e.repeat && !e.nativeEvent.isComposing && !e.defaultPrevented && accept())e.preventDefault()
        }}
        onChange={e=>onChange(e.target.value)} />
      {available&&<button type="button" id={name+'-hint'} className="du-suggestion" aria-controls={name}
        onClick={accept}>Use suggestion <kbd>Tab</kbd></button>}
    </>:
      <div className="du-options">{(kind==='approval'?['approve','reject']:options??[]).map(option=>
        <Choice key={option} name={name} option={kind==='approval'?(option==='approve'?'Approve':'Reject'):option}
          active={value===option} onSelect={()=>onChange(option)}/>)}</div>}
  </fieldset>
}
