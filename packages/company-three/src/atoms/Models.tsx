import { Color } from 'three'
import { milestonePercent, projectLabel } from '../layout'
import { milestoneColor } from '../geometry'
import type { CompanySite, ModelParts, ProjectProgress } from '../types'
import { SceneLabel } from './SceneLabel'

export function Model({parts}: {parts: ModelParts}) {
  return <>
    <mesh geometry={parts[0]}><meshLambertMaterial vertexColors/></mesh>
    <mesh geometry={parts[1]}><meshBasicMaterial vertexColors/></mesh>
  </>
}

export function WorkerRing({active, color}: {active: boolean; color: string}) {
  return <>
    <mesh rotation-x={-Math.PI/2}><circleGeometry args={[.34,24]}/><meshBasicMaterial color="#0f2036"/></mesh>
    <mesh rotation-x={-Math.PI/2} position-y={.009}>
      <ringGeometry args={[.32,active ? .45 : .35,32]}/>
      <meshBasicMaterial color={active ? 'white' : color}/>
    </mesh>
  </>
}

export function DistrictGlow({active, color}: {active: boolean; color: string}) {
  return <>
    <mesh position-y={-.67} rotation-x={-Math.PI/2}>
      <ringGeometry args={[2.69,active ? 2.75 : 2.71,72]}/>
      <meshBasicMaterial color={color} transparent opacity={active ? .89 : .34}/>
    </mesh>
    <mesh position-y={-.76} rotation-x={-Math.PI/2} raycast={()=>{}}>
      <planeGeometry args={[7.4,7.4]}/>
      <shaderMaterial transparent depthWrite={false} uniforms={{tint:{value:new Color(color)}}}
        vertexShader={`varying vec2 v; void main(){v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`}
        fragmentShader={`varying vec2 v; uniform vec3 tint;
          void main(){float r=length(v-.5); gl_FragColor=vec4(tint, .23*(1.-smoothstep(.22,.5,r)));}`}/>
    </mesh>
  </>
}

export function ProjectSign({site, title, index, active, onSelect, progress, progressBars, roof, grid}: {
  site: CompanySite
  title: string
  progress?: ProjectProgress
  progressBars?: boolean
  roof?: number
  grid?: boolean
  index: number
  active: boolean
  onSelect: () => void
}) {
  const {count, tooltip} = projectLabel(title, progress)
  const compact = grid && !!count
  const bar = progressBars && progress
  const single = progress?.length === 1 ? progress[0] : undefined
  return <SceneLabel layer={3} maxSpan={grid ? 6 : undefined} position={[0,roof ?? site.roof,-.9]}>
    <button data-clay-project={index} title={tooltip} aria-label={'Select project '+tooltip} onClick={onSelect}
      style={{display:'grid',gridTemplateColumns:'minmax(0,1fr)',maxWidth:'100%',width:bar?'min(31vw,152px)':undefined,gap:4,padding:compact ? '4px 6px' : '6px 9px',
        borderRadius:8,cursor:'pointer',font:'600 12px system-ui',lineHeight:'16px',background:'#0c192df5',color:'#f2f7ff',
        boxShadow:'0 4px 14px #050d1b80',border:'1px solid '+site.color+(active?'':'77')}}>
      <span style={{display:'flex',alignItems:'center',gap:compact ? 4 : 7}}>
        {!compact && <span style={{color:site.color,font:'bold 11px monospace'}}>{String(index + 1).padStart(2, '0')}</span>}
        <span style={{maxWidth:'min(14vw,132px)',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{title}</span>
        {count && <span style={{marginLeft:'auto',color:site.color,font:'bold 11px monospace',whiteSpace:'nowrap'}}>{count}</span>}
      </span>
      {bar ? <span aria-hidden style={{height:4,borderRadius:2,background:'#314661',overflow:'hidden'}}>
        <span style={{display:'block',height:'100%',borderRadius:2,background:milestoneColor('done'),
          width:milestonePercent(bar)+'%'}}/>
      </span> : single ? <span aria-hidden style={{textAlign:'left',font:'500 11px system-ui',lineHeight:'14px',maxWidth:'min(28vw,196px)',
        overflow:'hidden',whiteSpace:'nowrap',textOverflow:'ellipsis',color:'#c6d6ed'}}>
        <strong style={{color:milestoneColor(single.status),textTransform:'capitalize'}}>{single.status}</strong>
        {' · ' + single.title}
      </span> : !!progress?.length && <span aria-hidden style={{display:'flex',gap:2}}>
        {progress.map(({status}, i) => <span key={i} style={{flex:1,height:4,borderRadius:2,background:milestoneColor(status)}}/>)}
      </span>}
    </button>
  </SceneLabel>
}
