import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { mount } from './mount'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { SceneMeter } from './SceneMeter'
import { Billboard, OrbitControls } from '@react-three/drei'
import { AdditiveBlending, Color, Group, LineSegments, Vector3 } from 'three'
import { branch, graphItems, palette, typeLabel, type Item } from './graphData'
import { useOverview } from './useOverview'
import { defaults, dt, simulation } from './forces'
import { SceneLabel } from './SceneLabel'
import './spatial.css'

const sizes = {Goal:0.33, Effort:0.237, Ticket:0.167, Session:0.123, Attention:0.156, Agent:0.18}
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const home = new Vector3(8.75,-1.41,8.09)
const fov = 41
const halfHeight = Math.tan(fov*Math.PI/360)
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
        <button className="tag" onClick={select} aria-pressed={focus} title={node.next || node.title}>
          {active && <small>{[typeLabel(node.type),node.status].filter(Boolean).join(' · ')}</small>}
          {node.title}
        </button>
      </SceneLabel>}
  </group>
}

type World = ReturnType<typeof simulation>
type Props = {
  items:Item[]; world:World; running:boolean; view:number
  current?:Item; select:(id:string)=>void; settle:()=>void
}

function Space({items,world,running,view,current,select,settle}:Props) {
  const size = useThree(s=>s.size)
  // Fit the bounding sphere at home zoom, including in a tall split pane.
  // Scale the world instead of moving the camera so user zoom survives a resize.
  const limit = home.length() * Math.sin(Math.atan(halfHeight * Math.min(1,size.width/size.height))) * .94
  const graph = useRef<Group>(null)
  const groups = useRef(new Map<string,Group>())
  const line = useRef<LineSegments>(null)
  const points = useMemo(()=>new Float32Array(world.links.length*6),[world])
  const family = new Set(branch(items,current?.id))
  const lit = (n:Item)=>family.has(n) || n.id===current?.parent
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
  useLayoutEffect(()=>{invalidate()},[world,running,invalidate])

  useFrame((_,delta)=>{
    if(running){
      bank.current+=Math.min(0.055,delta)
      while(bank.current>=dt){
        bank.current-=dt
        if(!world.advance(defaults)){settle(); break}
      }
      invalidate()
    }
    let radius=1
    for(const b of world.bodies){
      groups.current.get(b.node.id)?.position.copy(b.p)
      radius=Math.max(radius,b.p.length()+sizes[b.node.type]*1.6)
    }
    graph.current?.scale.setScalar(Math.min(1,limit/radius))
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
    <group ref={graph}>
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

function createWorld(items:Item[]) {
  const world=simulation(items)
  if(reduced) while(world.advance(defaults)) { /* show a static settled graph */ }
  return world
}

function App(){
  const {overview,notice}=useOverview()
  const items=useMemo(()=>graphItems(overview),[overview])
  const [restart,replay]=useState(0)
  const world=useMemo(()=>createWorld(items),[items,restart])
  const [view,setView]=useState(0)
  const [motion,setMotion]=useState<'running'|'paused'|'settled'>(reduced?'settled':'running')
  const [id,select]=useState('')
  useLayoutEffect(()=>{
    if(!reduced)setMotion(previous=>previous==='settled'?'running':previous)
  },[world])
  const current=items.find(n=>n.id===id)
  const reset=()=>setView(v=>v+1)
  function cycle(direction:number){
    const i=current ? items.indexOf(current) : direction>0 ? -1 : 0
    if(items.length) select(items[(i+direction+items.length)%items.length].id)
  }
  return <main className="spatial" tabIndex={0}
    aria-label={overview.board.sample?'Spatial graph, sample data':'Spatial graph'}
    aria-description="Drag to orbit, scroll to zoom. Use left and right arrows to inspect nodes, Escape to clear and Home to reset the view."
    onDoubleClick={event=>{if(event.target instanceof HTMLCanvasElement)reset()}}
    onKeyDown={event=>{
      if(event.altKey || event.metaKey || event.ctrlKey)return
      switch(event.key){
        case 'ArrowLeft': cycle(-1); break
        case 'ArrowRight': cycle(1); break
        case 'Escape': select(''); break
        case 'Home': reset(); break
        case ' ':
          if(event.target!==event.currentTarget || reduced || event.repeat)return
          if(motion==='settled')world.reheat()
          setMotion(motion==='running'?'paused':'running')
          break
        case 'r':
          if(reduced || event.repeat)return
          replay(n=>n+1)
          setMotion('running')
          break
        default:return
      }
      event.preventDefault()
    }}>
    {notice}
    <Canvas frameloop="demand" dpr={[1,2]} camera={{fov,position:home.toArray(),far:100}}
      onPointerMissed={()=>select('')} fallback={<p>WebGL 2 required</p>}>
      <SceneMeter/>
      <Space items={items} world={world} view={view} current={current} select={select}
        running={motion==='running'} settle={()=>setMotion('settled')}/>
    </Canvas>
  </main>
}

mount(<App/>)
