import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Grid, OrbitControls } from '@react-three/drei'
import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, Group,
  Mesh, Raycaster, SphereGeometry, Vector2,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { SceneLabel } from './SceneLabel'

type Worker = { id: string; name: string; role: string; project: number; status: string }
type Props = {
  workers: Worker[]
  projects: string[]
  selected: string
  onWorker: (id: string) => void
  onProject: (index: number) => void
  onDropWorker?: (id: string, project: number) => void
  onFps: (fps: number) => void
  paused?: boolean
}
const sites = [
  { x: -3.57, z: 1.82, color: '#50f8d1', glass: '#155767', roof: 3.52 },
  { x: 0, z: -2.68, color: '#ffbe61', glass: '#724535', roof: 2.83 },
  { x: 3.57, z: 1.82, color: '#bc9bff', glass: '#534985', roof: 3.1 },
]
const ink = '#101d36'
const trim = '#527195'
const tau = Math.PI * 2

// Bake the many small architectural details into one draw per material.
function batch() {
  const parts: BufferGeometry[] = []
  function add(shape: BufferGeometry, color: string, x: number, y: number, z: number, yaw = 0) {
    const g = shape.index ? shape.toNonIndexed() : shape
    g.rotateY(yaw).translate(x, y, z)
    const rgb = new Color(color)
    const colors = new Float32Array(g.getAttribute('position').count * 3)
    for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i)
    g.setAttribute('color', new Float32BufferAttribute(colors, 3))
    parts.push(g)
  }
  return {
    box(color: string, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0, round = 0) {
      add(round ? new RoundedBoxGeometry(w,h,d,1,round) : new BoxGeometry(w,h,d), color,x,y,z,yaw)
    },
    disc(color: string, x: number, y: number, z: number, r: number, h: number, sides = 36) {
      add(new CylinderGeometry(r,r,h,sides),color,x,y,z,Math.PI/sides)
    },
    ball(color: string, x: number, y: number, z: number, r: number) {
      add(new SphereGeometry(r,12,8),color,x,y,z)
    },
    finish: () => mergeGeometries(parts),
  }
}

function architecture(index: number) {
  const {color, glass} = sites[index]
  const base = batch(), light = batch()
  base.disc('#121e33',0,-.47,0,2.4,.28,12)
  light.disc(color,0,-.36,0,2.57,.055,12)
  base.disc('#293c5a',0,-.205,0,2.66,.26,12)
  base.disc('#415575',0,-.055,0,2.59,.1,12)
  base.disc('#243851',0,-.01,0,2.51,.026,12)
  for (let i = 0; i < 48; i++) {
    const a = tau * i/48, x = Math.sin(a), z = Math.cos(a)
    light.box(i%4 === 0 ? color : trim,2.36*x,.009,2.36*z,.18,.012,.036,a)
    if (i%4 === 0) light.box(color,2.58*x,-.2,2.58*z,.34,.05,.025,a)
  }
  // The back half of each deck holds the skyline. The front stays clear for the crew.
  function tower(x: number, z: number, w: number, d: number, floors: number, angle: number) {
    const h = floors * .345
    base.box(ink,x,h/2+.05,z,w,h+.1,d,angle,.05)
    base.box(glass,x,h/2+.09,z,w+.025,h-.07,d+.025,angle,.035)
    for (let f = 0; f < floors; f++) {
      const y = .25+f*.345
      base.box('#314462',x,y-.15,z,w+.09,.076,d+.09,angle,.022)
      for (let side = 0; side < 4; side++) {
        const a = angle + side*Math.PI/2, length = side%2 ? d : w
        const depth = (side%2 ? w : d)/2+.018
        const n = Math.max(2,Math.round(length/.24))
        for (let j=0; j<n; j++) {
          const u = length*((j+.5)/n-.5)
          const lit = (j*7+f*5+side*2+index)%9
          light.box(lit<3 ? color : lit<4 ? '#d0e9ff' : ink,
            x+u*Math.cos(a)+depth*Math.sin(a),y,z-u*Math.sin(a)+depth*Math.cos(a),
            length/n*.63,.13,.018,a)
        }
      }
    }
    light.box(color,x,h+.095,z,w+.09,.045,d+.09,angle)
    base.box(trim,x,h+.18,z,w+.13,.13,d+.13,angle,.04)
    base.box(ink,x,h+.26,z,w*.63,.085,d*.65,angle,.02)
    for (const s of [-1,0,1]) base.box(trim,x+s*.12,h+.31,z,.052,.017,d*.36,angle)
    return h+.31
  }
  if (index === 1) {
    for (let i=0; i<4; i++) {
      const y = .25 + i*.4, r = .88-i*.055
      base.disc(glass,0,y,-.76,r,.4)
      base.disc(ink,0,y-.14,-.76,r+.08,.12)
      base.disc(trim,0,y+.16,-.76,r+.08,.09)
      for(let j=0; j<24; j++) {
        const a = tau*j/24
        light.box((j+i)%4 === 0 ? ink : color,Math.sin(a)*r,y+.01,-.76+Math.cos(a)*r,.148,.132,.018,a)
      }
    }
    base.disc(ink,0,1.73,-.76,.55,.18)
    light.disc(color,0,1.82,-.76,.5,.035)
    base.disc(trim,0,1.89,-.76,.36,.11)
    base.disc(ink,0,2.05,-.76,.047,.36)
    light.ball(color,0,2.24,-.76,.096)
    for(const sign of [-1,1]) tower(1.42*sign,-.62,.61,.77,2,.32*sign)
  } else {
    const left = index === 0
    const apex = tower(left ? -.18 : .49,-1.04,left ? 1.22 : .98,1,left ? 6 : 5,left ? -.32 : .32)
    tower(left ? 1.05 : -.65,-.75,.83,.94,left ? 3 : 4,.29)
    tower(left ? -1.4 : 1.47,-.48,.56,.65,2,-.25)
    const mast = left ? -.18 : .49
    base.disc(trim,mast,apex+.21,-1.04,.031,.43,8)
    light.ball(color,mast,apex+.43,-1.04,.073)
  }
  return [base.finish(),light.finish()]
}

function Model({parts}: {parts: BufferGeometry[]}) {
  return <>
    <mesh geometry={parts[0]}><meshLambertMaterial vertexColors/></mesh>
    <mesh geometry={parts[1]}><meshBasicMaterial vertexColors/></mesh>
  </>
}

// Workers share a small set of geometries, independent of roster size.
const roles = ['Builder','Tester','Explorer','Lead','Owner','PR reviewer']
function robot(role: string, color: string) {
  const shell = batch(), lights = batch(), ivory = '#eef7ff'
  shell.box(color,0,.32,0,.38,.34,.32,0,.09)
  shell.box(ink,0,.17,0,.29,.13,.25,0,.05)
  shell.box(ivory,0,.67,0,.73,.51,.52,0,.145)
  shell.box('#071322',0,.66,.208,.61,.32,.17,0,.083)
  for (const s of [-1,1]) {
    lights.box('#80fffc',s*.128,.68,.299,.064,.146,.028,0,.014)
    shell.box(color,s*.36,.65,0,.097,.216,.211,0,.046)
    shell.box(ivory,s*.274,.31,.01,.135,.235,.15,0,.065)
    shell.ball(ink,s*.27,.19,.017,.075)
  }
  if (role === 'Builder') {
    shell.box(color,0,.904,0,.72,.135,.54,0,.065)
    shell.box(color,0,.849,.27,.78,.052,.21,0,.024)
  } else if (role === 'Tester') {
    shell.disc(ink,0,.996,0,.024,.216,8)
    lights.ball(color,0,1.12,0,.083)
  } else if (role === 'Explorer') {
    for (const s of [-1,1]) shell.box(color,s*.26,.965,-.03,.115,.254,.15,0,.05)
  } else if (role === 'Lead') {
    shell.box(color,0,.946,0,.145,.186,.39,0,.065)
    lights.box('#ffb95e',0,.98,.2,.08,.095,.04)
  } else if (role === 'Owner') {
    shell.disc('#ffb438',0,.95,0,.234,.11,8)
    for (const s of [-1,0,1]) lights.box('#ffd562',s*.175,1.04,0,.087,s ? .19 : .29,.13)
  } else {
    shell.disc(ink,0,1.03,0,.052,.24,8)
    shell.box(color,0,1.117,0,.86,.068,.105,0,.032)
    lights.ball('#ff9d85',0,1.14,0,.076)
  }
  lights.disc(color,0,.102,0,.117,.045,14)
  return [shell.finish(),lights.finish()]
}

function Bot({worker, slot, count, parts, active, paused, pick}: {
  worker: Worker; slot: number; count: number; parts: BufferGeometry[]
  active: boolean; paused?: boolean; pick: () => void
}) {
  const [hover, setHover] = useState(false)
  const body = useRef<Group>(null)
  const actor = useRef<Group>(null)
  const time = useRef(slot*2.35)
  const busy = worker.status === 'working'
  const color = ['failed','interrupted'].includes(worker.status) ? '#ff657d' : worker.status === 'stopping' ? '#ffb56b'
    : worker.status === 'done' ? '#77ffb1' : sites[worker.project].color
  const columns = Math.min(count,Math.ceil(Math.sqrt(count*3.6)))
  const rows = Math.ceil(count/columns), row = Math.floor(slot/columns)
  const n = Math.min(columns,count-row*columns)
  const spread = rows === 1 ? .4 : row/(rows-1)
  const stride = Math.min(1.2,(4.2-spread*1.35)/n)
  const x = stride*(slot%columns-(n-1)/2)
  const z = .46+spread*1.25-.1*x*x
  const size = Math.min(.96,stride*.96,1.85/rows)
  useFrame(({camera},delta)=>{
    if(!actor.current || !body.current) return
    if(!paused && !hover) time.current += Math.min(.08,delta)*(busy ? 2.35 : 1)
    const t = time.current
    actor.current.position.x = x+Math.sin(t*.96)*size*(busy ? .19 : .085)
    actor.current.position.z = z+Math.cos(t*.88)*size*.074
    body.current.position.y = .08+Math.sin(t*2.3)*.059
    body.current.rotation.y = Math.atan2(camera.position.x,camera.position.z)+Math.cos(t)*.19
    body.current.rotation.z = Math.sin(t*1.2)*.055
  })
  return <group ref={actor} position={[x,.018,z]} scale={size}
    onPointerOver={e=>{e.stopPropagation();setHover(true)}}
    onPointerOut={()=>setHover(false)}
    onClick={e=>{e.stopPropagation();if(e.delta<6) pick()}}>
    <mesh rotation-x={-Math.PI/2}><circleGeometry args={[.34,24]}/><meshBasicMaterial color="#0f2036"/></mesh>
    <mesh rotation-x={-Math.PI/2} position-y={.009}>
      <ringGeometry args={[.32,active||hover ? .45 : .35,32]}/>
      <meshBasicMaterial color={active||hover ? 'white' : color}/>
    </mesh>
    <group ref={body}>
      <group rotation-x={-.29}><Model parts={parts}/></group>
      <mesh position={[0,.59,-.15]}>
        <boxGeometry args={[.98,1.15,.78]}/><meshBasicMaterial visible={false}/>
      </mesh>
    </group>
    {(hover || active) && <SceneLabel layer={5} position={[0,1.53,0]}>
      <span style={{pointerEvents:'none',display:'block',padding:'4px 8px',borderRadius:6,color:'white',
        background:'#0b152aee',font:'600 11px system-ui',border:'1px solid '+color}}>{worker.name}</span>
    </SceneLabel>}
  </group>
}

function Bridge({index, paused}: {index: number; paused?: boolean}) {
  const a = sites[index], b = sites[(index+1)%3]
  const dx = b.x-a.x, dz = b.z-a.z, length = Math.hypot(dx,dz)
  const train = useRef<Mesh>(null)
  const clock = useRef(index*.32)
  useFrame((_,delta)=>{
    if(!paused) clock.current += Math.min(delta,.08)*.29
    if(train.current) train.current.position.z = (length-4.6)*(clock.current%1-.5)
  })
  return <group position={[(a.x+b.x)/2,-.21,(a.z+b.z)/2]} rotation-y={Math.atan2(dx,dz)}>
    <mesh><boxGeometry args={[.66,.13,length-4]}/><meshLambertMaterial color={ink}/></mesh>
    {[-1,1].map(s=><mesh key={s} position={[s*.276,.08,0]}>
      <boxGeometry args={[.043,.06,length-4]}/><meshBasicMaterial color={s<0?a.color:b.color}/>
    </mesh>)}
    <mesh ref={train} position-y={.095}>
      <boxGeometry args={[.12,.045,.29]}/><meshBasicMaterial color="#ddffff"/>
    </mesh>
  </group>
}

function District({index, target, ...props}: Props & {index: number; target: boolean}) {
  const site = sites[index]
  const title = props.projects[index] || 'Project '+(index+1)
  const team = props.workers.filter(w=>w.project===index)
  const active = target || team.some(w=>w.id===props.selected)
  const parts = useMemo(()=>architecture(index),[index])
  const models = useMemo(()=>roles.map(role=>robot(role,site.color)),[site])
  useEffect(()=>()=>{ for (const pair of [parts,...models]) for (const geometry of pair) geometry.dispose() },[models,parts])
  return <group position={[site.x,0,site.z]} userData={{district:index}}
    onClick={e=>{e.stopPropagation();if(e.delta<6) props.onProject(index)}}>
    <Model parts={parts}/>
    <mesh position-y={-.67} rotation-x={-Math.PI/2}>
      <ringGeometry args={[2.69,active ? 2.75 : 2.71,72]}/>
      <meshBasicMaterial color={site.color} transparent opacity={active ? .89 : .34}/>
    </mesh>
    <mesh position-y={-.76} rotation-x={-Math.PI/2} raycast={()=>{}}>
      <planeGeometry args={[7.4,7.4]}/>
      <shaderMaterial transparent depthWrite={false} uniforms={{tint:{value:new Color(site.color)}}}
        vertexShader={`varying vec2 v; void main(){v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`}
        fragmentShader={`varying vec2 v; uniform vec3 tint;
          void main(){float r=length(v-.5); gl_FragColor=vec4(tint, .23*(1.-smoothstep(.22,.5,r)));}`}/>
    </mesh>
    <SceneLabel layer={3} position={[0,site.roof,-.9]}>
      <button title={title} aria-label={'Select project '+title} onClick={()=>props.onProject(index)}
        style={{display:'flex',alignItems:'center',gap:7,padding:'6px 9px',borderRadius:8,cursor:'pointer',
          font:'600 12px system-ui',lineHeight:'16px',background:'#0c192df5',color:'#f2f7ff',
          boxShadow:'0 4px 14px #050d1b80',border:'1px solid '+site.color+(active?'':'77')}}>
        <span style={{color:site.color,font:'bold 11px monospace'}}>0{index+1}</span>
        <span style={{maxWidth:'min(14vw,132px)',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{title}</span>
      </button>
    </SceneLabel>
    {team.map((w,i)=>{
      const variant = Math.max(0,roles.indexOf(w.role))
      return <Bot key={w.id} worker={w} slot={i} count={team.length} active={props.selected===w.id}
        parts={models[variant]} pick={()=>props.onWorker(w.id)} paused={props.paused}/>
    })}
  </group>
}

function World(props: Props) {
  const {camera, size, gl, scene} = useThree()
  const zoom = Math.min(size.width/14.2,size.height/8.85)
  const [target,drag] = useState(-1)
  const stats = useRef({frames:0,time:0})
  useFrame((_,dt)=>{
    const s = stats.current
    s.frames++
    s.time += dt
    if(s.time >= 1) {
      props.onFps(Math.round(s.frames/s.time))
      s.frames = s.time = 0
    }
  })
  useLayoutEffect(()=>{
    camera.zoom = zoom
    camera.updateProjectionMatrix()
  },[camera,zoom])
  const {onDropWorker,workers} = props
  useEffect(()=>{
    const container = gl.domElement.parentElement
    if(!container || !onDropWorker) return
    const ray = new Raycaster(), point = new Vector2()
    function district(event: DragEvent) {
      const rect = gl.domElement.getBoundingClientRect()
      point.set(2*(event.clientX-rect.left)/rect.width-1,1-2*(event.clientY-rect.top)/rect.height)
      ray.setFromCamera(point,camera)
      const hit = ray.intersectObjects(scene.children.filter(child=>child.userData.district !== undefined),true)
        .find(h=>!(h.object instanceof Mesh && h.object.material.transparent))
      if(!hit) return -1
      let obj = hit.object
      while(obj.parent && obj.userData.district===undefined) obj=obj.parent
      return obj.userData.district as number
    }
    function over(e:DragEvent) {
      if(!e.dataTransfer?.types.includes('text/plain')) return
      const index = district(e)
      if(index>=0) e.preventDefault()
      drag(index)
    }
    function leave(){drag(-1)}
    function drop(e:DragEvent) {
      leave()
      const id = e.dataTransfer?.getData('text/plain')
      const index = district(e)
      if(id && index>=0 && workers.some(w=>w.id===id)) {
        e.preventDefault()
        onDropWorker?.(id,index)
      }
    }
    container.addEventListener('dragover',over)
    container.addEventListener('dragleave',leave)
    container.addEventListener('drop',drop)
    window.addEventListener('dragend',leave)
    return ()=>{
      container.removeEventListener('dragover',over)
      container.removeEventListener('dragleave',leave)
      container.removeEventListener('drop',drop)
      window.removeEventListener('dragend',leave)
    }
  },[gl,camera,scene,onDropWorker,workers])
  return <>
    <hemisphereLight intensity={1.72} color="#e6f1ff" groundColor="#7481ba"/>
    <directionalLight position={[-5,9,4]} intensity={2.15} color="#fffaff"/>
    <directionalLight position={[5,5,-6]} intensity={1.75} color="#99c7ff"/>
    <Grid args={[52,52]} position-y={-.85} cellSize={.66} sectionSize={3.3}
      cellColor="#243d5c" sectionColor="#315273" cellThickness={.51} sectionThickness={.84}
      fadeFrom={0} fadeDistance={12} fadeStrength={1.6}/>
    {sites.map((_,i)=><Bridge key={i} index={i} paused={props.paused}/>)}
    {sites.map((_,i)=><District key={i} index={i} {...props} target={target===i}/>)}
    <OrbitControls makeDefault target={[0,.64,0]} enablePan={false} minZoom={zoom*.68}
      maxZoom={zoom*3.1} minPolarAngle={.28} maxPolarAngle={1.28} dampingFactor={.13}/>
  </>
}

export function CompanyCity(props: Props) {
  return <div style={{width:'100%',height:'100%',position:'relative',isolation:'isolate',overflow:'hidden',
    background:'radial-gradient(ellipse at 50% 50%, #182e48 0%, #0c182b 63%, #080f1d 100%)'}}>
    <Canvas orthographic flat dpr={[1,1.6]} camera={{position:[0,14.64,20],near:.1,far:80}}
      fallback={<p>Enable WebGL 2 to explore the city.</p>}>
      <World {...props}/>
    </Canvas>
  </div>
}
