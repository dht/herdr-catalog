import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { SceneMeter } from './SceneMeter'
import { Billboard, OrbitControls } from '@react-three/drei'
import { AdditiveBlending, Color, Group, LineSegments, Vector3 } from 'three'
import { branch, items, palette, sample, typeLabel, type Item } from './graphData'
import { defaults, dt, simulation, type Forces } from './forces'
import { SceneLabel } from './SceneLabel'
import './spatial.css'

const sizes = {Goal:0.33, Effort:0.237, Ticket:0.167, Session:0.123, Attention:0.156}
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const home = new Vector3(8.75,-1.41,8.09)
const stars = new Float32Array(Array.from({length:900},(_,i)=>
  new Vector3().setFromSphericalCoords(23+i%9,Math.acos(1-2*(i+0.5)/900),i*2.39996).toArray()).flat())

function Orb({node, focus, dim, select}: {
  node:Item; focus:boolean; dim:boolean; select:()=>void
}) {
  const [hover,setHover] = useState(false)
  const r = sizes[node.type]
  const color = dim && !hover ? '#455878' : palette[node.type]
  const active = focus || hover
  return <group>
    <Billboard>
      <mesh>
        <planeGeometry args={[r*6,r*6]}/>
        <shaderMaterial transparent depthWrite={false} blending={AdditiveBlending}
          uniforms={{tint:{value:new Color(color)}}}
          vertexShader="varying vec2 v; void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}"
          fragmentShader="uniform vec3 tint; varying vec2 v;void main(){float a=max(0.,1.-2.*length(v-.5));gl_FragColor=vec4(tint,a*a*.8);}"/>
      </mesh>
      {active && <mesh>
        <ringGeometry args={[r*1.45,r*1.45+0.025,56]}/>
        <meshBasicMaterial color="white"/>
      </mesh>}
    </Billboard>
    <mesh onClick={e=>{e.stopPropagation();if(e.delta<5)select()}}
      onPointerOver={e=>{e.stopPropagation();setHover(true)}} onPointerOut={()=>setHover(false)}>
      <sphereGeometry args={[r,36,24]}/>
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.22} roughness={0.28} metalness={0.16}/>
    </mesh>
    {node.type==='Goal' && <mesh rotation={[1.16,0.54,0]}>
      <torusGeometry args={[r*1.54,0.011,8,64]}/>
      <meshBasicMaterial color={color}/>
    </mesh>}
    {(active || (node.type==='Goal' && !dim)) &&
      <SceneLabel position={[0,0,0]} layer={active?4:1}>
        <button className={'tag'+(active?' chosen':'')} onClick={select}>{node.title}</button>
      </SceneLabel>}
  </group>
}

type World = ReturnType<typeof simulation>
type Props = {
  world:World; paused:boolean; settings:Forces; revision:number; view:number
  current?:Item; select:(id:string)=>void; settle:()=>void
}

function Space({world,paused,settings,revision,view,current,select,settle}:Props) {
  const size = useThree(s=>s.size)
  const groups = useRef(new Map<string,Group>())
  const line = useRef<LineSegments>(null)
  const points = useMemo(()=>new Float32Array(world.links.length*6),[world])
  const family = branch(items,current?.id)
  const lit = (n:Item)=>family.includes(n) || n.id===current?.parent
  const colors = new Float32Array(world.links.flatMap(({parent,child})=>
    [parent,child].flatMap(b=>new Color(lit(child.node)?palette[b.node.type]:'#354569').toArray())))
  const bank = useRef(0)
  const invalidate = useThree(s=>s.invalidate)
  const camera = useThree(s=>s.camera)
  useLayoutEffect(()=>{
    camera.position.copy(home)
    camera.lookAt(0,0,0)
    invalidate()
  },[camera,view,invalidate])
  useLayoutEffect(()=>{invalidate()},[world,revision,paused,settings,invalidate])

  useFrame((_,delta)=>{
    if(!paused){
      bank.current+=Math.min(0.055,delta)
      while(bank.current>=dt){
        bank.current-=dt
        if(!world.advance(settings)){settle(); break}
      }
      invalidate()
    }
    for(const b of world.bodies) groups.current.get(b.node.id)?.position.copy(b.p)
    if(line.current){
      const a=line.current.geometry.attributes.position
      world.links.forEach(({parent,child},i)=>{
        a.setXYZ(2*i,parent.p.x,parent.p.y,parent.p.z)
        a.setXYZ(2*i+1,child.p.x,child.p.y,child.p.z)
      })
      a.needsUpdate=true
    }
  })

  return <>
    <OrbitControls key={view} minDistance={4} maxDistance={22} enablePan={false} enableDamping={!reduced}/>
    <hemisphereLight intensity={1.1} groundColor="#475889"/>
    <directionalLight position={[1,5,4]} intensity={3.3}/>
    <directionalLight position={[-5,-1,-4]} intensity={2} color="#abbdff"/>
    <points>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[stars,3]}/></bufferGeometry>
      <pointsMaterial color="#c2d7ff" size={0.045} transparent opacity={0.53}/>
    </points>
    <group scale={Math.min(1,size.width/size.height)}>
      <lineSegments ref={line} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[points,3]}/>
          <bufferAttribute attach="attributes-color" args={[colors,3]}/>
        </bufferGeometry>
        <lineBasicMaterial vertexColors transparent opacity={0.8}/>
      </lineSegments>
      {world.bodies.map(({node})=><group key={node.id} ref={g=>{if(g)groups.current.set(node.id,g);else groups.current.delete(node.id)}}>
        <Orb node={node} focus={node===current} dim={!lit(node)} select={()=>select(node.id)}/>
      </group>)}
    </group>
  </>
}

function createWorld() {
  const world=simulation(items)
  if(reduced) while(world.advance(defaults)) { /* show a static settled graph */ }
  return world
}

function App(){
  const [world,setWorld]=useState(createWorld)
  const [revision,bump]=useState(0)
  const [view,setView]=useState(0)
  const [settings,setSettings]=useState(defaults)
  const [state,setState]=useState<'Running'|'Paused'|'Settled'>(reduced?'Settled':'Running')
  const [id,select]=useState('')
  const current=items.find(n=>n.id===id)
  const family=branch(items,id)
  const tickets=family.filter(n=>n.type==='Ticket')
  const requests=family.filter(n=>n.type==='Attention'&&n.status==='open')
  const related=items.filter(n=>current?n.id===current.parent||n.parent===id:n.type==='Goal')
  function run(replay:boolean){
    if(replay) setWorld(simulation(items))
    else world.reheat()
    bump(v=>v+1)
    setState('Running')
  }
  function tune(k:keyof Forces,value:number){
    const next={...settings,[k]:value}
    setSettings(next)
    world.wake()
    if(reduced && state==='Settled') while(world.advance(next)) { /* no animation */ }
    else if(state!=='Paused') setState('Running')
  }
  return <main>
    <header>
      <h1>Spatial graph</h1>{sample && <small>Sample data</small>}
      <nav><a href="/?view=graph">Work graph</a><a href="/?view=scenes">All scenes ↗</a></nav>
    </header>
    <section className="stage">
      <div className="legend">{Object.entries(palette).map(([type,c])=>
        <span key={type}><i style={{background:c}}/>{typeLabel(type)}</span>)}</div>
      <div className="canvas">
        <Canvas frameloop="demand" dpr={[1,2]} camera={{fov:41,position:home.toArray(),far:100}}
          onPointerMissed={()=>select('')} fallback={<p>WebGL 2 required</p>}>
          <SceneMeter/>
          <Space {...{world,settings,revision,view,current,select}} paused={state!=='Running'} settle={()=>setState('Settled')}/>
        </Canvas>
      </div>
      <footer>Drag to orbit · Scroll to zoom<button onClick={()=>setView(v=>v+1)}>Reset view</button></footer>
    </section>
    <aside>
      <section>
        <div className="heading"><h2>Physics</h2><small>{state}</small></div>
        <div className="actions">
          <button onClick={()=>run(true)}>↻ Replay</button>
          <button onClick={()=>run(false)}>Reheat</button>
          <button disabled={state==='Settled'} onClick={()=>setState(state==='Paused'?'Running':'Paused')}>{state==='Paused'?'Resume':'Pause'}</button>
        </div>
        {(['spread','tension'] as const).map(k=><label key={k}>
          {k==='spread'?'Repulsion':'Spring tension'}
          <output>{settings[k].toFixed(2)}×</output>
          <input type="range" min={0.35} max={2} step={0.05} value={settings[k]} onChange={e=>tune(k,+e.target.value)}/>
        </label>)}
      </section>
      <section>
        <div className="heading"><h2>Inspect</h2><small>{items.length} nodes</small></div>
        <select aria-label="Inspect node" value={id} onChange={e=>select(e.target.value)}>
          <option value="">All work</option>
          {items.map(n=><option key={n.id} value={n.id}>{typeLabel(n.type)} · {n.title}</option>)}
        </select>
        <div aria-live="polite">
          {current && <><small>{current.kind??typeLabel(current.type)} {current.status && '· '+current.status}</small>
            <h3>{current.title}</h3></>}
          {current?.next && <p>{current.next}</p>}
          {tickets.length>0 && <p>{tickets.filter(t=>t.status==='done').length} / {tickets.length} tickets done · {requests.length} open requests</p>}
        </div>
        {related.map(n=><button className="link" key={n.id} onClick={()=>select(n.id)}>
          <i style={{background:palette[n.type]}}/>{n.title}<span>›</span></button>)}
      </section>
    </aside>
  </main>
}

createRoot(document.getElementById('root')!).render(<App/>)
