import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Billboard, OrbitControls } from '@react-three/drei'
import { AdditiveBlending, BackSide, Color, DoubleSide, Group, Mesh, Raycaster, Vector2, Vector3 } from 'three'
import state from '../../../herdr/data/state.json'
import { people } from './data'
import { SceneLabel } from './SceneLabel'
import { Builder } from './Builder'
import { framing, layout, type Job } from './OrbitWorld'

type Project = {id:string;title:string;codename?:string;kind?:string}
export const projects=(state.goals as Project[]).map((g,index)=>({
  ...g, index, name:g.codename||g.title, kind:g.kind??'Epic',
  efforts:(state.efforts as {id:string;goal:string;title:string}[]).filter(e=>e.goal===g.id),
}))
export type Drag = {worker:string;x:number;y:number}
type Props={
  paused:boolean; reset:number; active:Job[]; target?:string
  choose:(goal:string,worker?:string)=>void
  inspect:(worker:string)=>void
  returnBot:(worker:string)=>void
  drag:(state:Drag|null)=>void
}

const sky = new Float32Array(Array.from({length:3900},(_,i)=>
  new Vector3().setFromSphericalCoords(17+3*Math.sin(i*5.11),Math.acos(1-2*(i+0.5)/3900),i*2.39996).toArray()).flat())

const sphereVertex=`
  varying vec3 p,n;
  void main(){
    p=normalize(position);
    n=normalMatrix*normal;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }
`
const surface=`
  varying vec3 p,n;
  uniform vec3 base,crest;
  uniform float phase;
  void main(){
    vec3 a=normalize(p)*3.7+phase;
    for(int i=1;i<=6;i++){
      float k=float(i);
      a+=.64/k*sin(k*a.zxy+1.2+phase);
      a+=.31/k*cos(k*a.yzx-1.2);
    }
    float cloud=.5+.5*sin(5.5*a.y+2.3*a.x+sin(6.*a.z));
    float belt=.5+.5*cos(21.*p.y+1.8*a.x+.6*sin(18.*a.y));
    float wisp=.5+.5*cos(41.*a.y+9.*a.x);
    float pigment=pow(.50*cloud+.33*belt+.17*wisp,2.);
    vec3 normal=normalize(n);
    float day=smoothstep(-.36,.92,dot(normal,normalize(vec3(-.72,.67,.49))));
    float limb=pow(1.-abs(normal.z),2.15);
    vec3 c=mix(base*.68,crest*1.65,pigment);
    c*=.08+1.45*day;
    c+=base*.15+limb*(base*2.8+crest*.6);
    c+=crest*3.5*pow(limb,5.);
    gl_FragColor=vec4(c,1.);
  }
`

function Backdrop(){
  return <>
    <mesh>
      <sphereGeometry args={[42,32,16]}/>
      <shaderMaterial side={BackSide} vertexShader={sphereVertex} fragmentShader={`
        varying vec3 p;
        void main(){
          vec2 xy=p.xy*3.;
          vec3 c=vec3(.004,.005,.017);
          c+=vec3(.06,.009,.027)*exp(-3.*dot(xy,xy));
          c+=vec3(.013,.009,.065)*exp(-6.*dot(xy+vec2(.42,.08),xy+vec2(.42,.08)));
          gl_FragColor=vec4(c,1.);
        }
      `}/>
    </mesh>
    <points>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[sky,3]}/></bufferGeometry>
      <pointsMaterial size={1.5} sizeAttenuation={false} color="#f1eaff" transparent opacity={0.49}/>
    </points>
    <hemisphereLight intensity={1.4} groundColor="#9880aa"/>
    <directionalLight position={[-4,4,6]} intensity={2.8}/>
    <directionalLight position={[5,-1,2]} intensity={0.96} color="#ffa993"/>
  </>
}

function Moons({radius,count,paused}:{radius:number;count:number;paused:boolean}){
  const ref=useRef<Group>(null)
  useFrame((_,dt)=>{if(ref.current&&!paused) ref.current.rotation.z+=Math.min(0.04,dt)*0.09})
  return <group ref={ref}>
    {Array.from({length:count},(_,i)=>
      <group key={i} rotation-z={0.25+i*2.39996}>
        <mesh position-x={radius}>
          <sphereGeometry args={[0.072,24,18]}/>
          <meshStandardMaterial color="#fff0cc" roughness={0.25} metalness={0.21}/>
        </mesh>
      </group>)}
  </group>
}

function Worker({job,offset,r,paused}:{job:Job;offset:number;r:number;paused:boolean}){
  const ref=useRef<Group>(null)
  const person=people.find(p=>p.id===job.worker)
  const angle=useRef(0.35)
  useFrame(({camera},dt)=>{
    if(!ref.current) return
    if(!paused) angle.current+=Math.min(dt,0.05)*0.38
    const t=angle.current+offset
    ref.current.position.set(r*Math.cos(t),r*Math.sin(t)*0.88,0.6*Math.sin(t))
    ref.current.scale.setScalar(Math.max(0.55,34/camera.zoom))
  })
  if(!person) return null
  return <group ref={ref} userData={{worker:job.worker}}>
    <group rotation-y={-0.39}><Builder role={person.role} color={person.color} paused={paused}/></group>
  </group>
}

type Body=ReturnType<typeof layout>['bodies'][number]
function Planet({project,body,active,paused,choose,target}:Pick<Props,'active'|'paused'|'choose'|'target'> & {project:typeof projects[number];body:Body}){
  const {id,index,efforts}=project
  const {colors,radius:r}=body
  const [over,hover]=useState(false)
  const group=useRef<Group>(null)
  const surfaceMesh=useRef<Mesh>(null)
  const uniforms=useMemo(()=>({base:{value:new Color(colors[0])},crest:{value:new Color(colors[1])},phase:{value:index*1.82}}),[colors,index])
  useFrame((_,dt)=>{
    group.current?.position.copy(body.p)
    if(surfaceMesh.current&&!paused) surfaceMesh.current.rotation.y+=Math.min(0.05,dt)*0.043
  })
  const lit=target===id || over
  return <group ref={group}>
    <mesh ref={surfaceMesh} userData={{goal:id}} rotation-z={[0.34,-0.25,0.52][index%3]}
      onPointerOver={e=>{e.stopPropagation();hover(true)}} onPointerOut={()=>hover(false)}
      onClick={e=>{e.stopPropagation();if(e.delta<5)choose(id)}}>
      <sphereGeometry args={[r,80,52]}/>
      <shaderMaterial uniforms={uniforms} vertexShader={sphereVertex} fragmentShader={surface}/>
    </mesh>
    <group rotation={[1.17+index%3*0.07,0.18,[-0.31,0.33,-0.55][index%3],'ZXY']}>
      {[1.26,1.44,1.51].map((k,i)=><mesh key={k}>
        <ringGeometry args={[r*k,r*(k+(i===1?0.045:0.012)),144]}/>
        <meshBasicMaterial color={colors[1]} side={DoubleSide} transparent opacity={i===1?0.62:0.4} depthWrite={false}/>
      </mesh>)}
      <Moons count={efforts.length} radius={r*1.51} paused={paused}/>
    </group>
    <Billboard>
      <mesh>
        <planeGeometry args={[r*4.8,r*4.8]}/>
        <shaderMaterial uniforms={uniforms} transparent blending={AdditiveBlending} depthWrite={false}
          vertexShader="varying vec2 v; void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}"
          fragmentShader="varying vec2 v; uniform vec3 base; void main(){float d=length(v-.5)*4.8; gl_FragColor=vec4(base,.5*exp(-4.5*abs(d-1.)));}"/>
      </mesh>
      {lit&&<mesh><ringGeometry args={[r*1.06,r*1.09,96]}/><meshBasicMaterial color="white"/></mesh>}
      <SceneLabel position={[0,-r,0]} layer={lit?5:2}>
        <button className={'planet-label'+(lit?' highlighted':'')} onClick={()=>choose(id)}
          data-project={id} title={project.title}
          onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();choose(id,e.dataTransfer.getData('application/x-orbit-worker'))}}>
          <strong>{project.name}</strong>
          <span>{project.kind} · {efforts.length} {efforts.length===1?'effort':'efforts'}</span>
        </button>
      </SceneLabel>
      {active.map((job,i)=><Worker key={job.id} job={job} offset={i*Math.PI*2/active.length} r={r+0.65} paused={paused}/>)}
    </Billboard>
  </group>
}

// Native drags deliver client coordinates. Test the actual spheres, ignoring
// their transparent glow planes and decorative rings.
function DragTargets(props:Props & {highlight:(id?:string)=>void}){
  const latest=useRef(props)
  latest.current=props
  const canvas=useThree(s=>s.gl.domElement)
  const {scene,camera}=useThree()
  useEffect(()=>{
    const ray=new Raycaster(), point=new Vector2()
    function hit(x:number,y:number){
      const rect=canvas.getBoundingClientRect()
      point.set((x-rect.left)*2/rect.width-1,1-(y-rect.top)*2/rect.height)
      ray.setFromCamera(point,camera)
      const targets: (Group|Mesh)[]=[]
      scene.traverse(o=>{if(o.userData.goal||o.userData.worker)targets.push(o as Group|Mesh)})
      const first=ray.intersectObjects(targets,true)[0]
      if(!first)return {}
      let o=first.object
      while(o.parent&&!o.userData.worker&&!o.userData.goal) o=o.parent
      return o.userData
    }
    function over(e:DragEvent){
      if(!e.dataTransfer?.types.includes('application/x-orbit-worker'))return
      const {goal}=hit(e.clientX,e.clientY)
      if(goal){e.preventDefault();e.dataTransfer.dropEffect='move'}
      latest.current.highlight(goal)
    }
    function clear(){latest.current.highlight()}
    function drop(e:DragEvent){
      clear()
      const worker=e.dataTransfer?.getData('application/x-orbit-worker')
      if(!worker)return
      e.preventDefault()
      const {goal}=hit(e.clientX,e.clientY)
      if(goal)latest.current.choose(goal,worker)
    }
    let held:(Drag & {pointer:number})|undefined
    function down(e:PointerEvent){
      if(e.button!==0)return
      const {worker}=hit(e.clientX,e.clientY)
      if(!worker)return
      e.stopImmediatePropagation()
      canvas.setPointerCapture(e.pointerId)
      held={pointer:e.pointerId,worker,x:e.clientX,y:e.clientY}
    }
    function move(e:PointerEvent){
      if(held?.pointer!==e.pointerId)return
      e.stopImmediatePropagation()
      latest.current.drag({worker:held.worker,x:e.clientX,y:e.clientY})
    }
    function cancel(){held=undefined;latest.current.drag(null)}
    function up(e:PointerEvent){
      if(held?.pointer!==e.pointerId)return
      e.stopImmediatePropagation()
      const {x,y,worker}=held
      cancel()
      if(document.elementFromPoint(e.clientX,e.clientY)?.closest('#idle-room')) latest.current.returnBot(worker)
      else if(Math.hypot(e.clientX-x,e.clientY-y)<6) latest.current.inspect(worker)
    }
    canvas.addEventListener('dragover',over)
    canvas.addEventListener('dragleave',clear)
    canvas.addEventListener('drop',drop)
    canvas.addEventListener('pointerdown',down,true)
    canvas.addEventListener('pointermove',move,true)
    canvas.addEventListener('pointerup',up,true)
    canvas.addEventListener('pointercancel',cancel)
    window.addEventListener('dragend',clear)
    return ()=>{
      canvas.removeEventListener('dragover',over)
      canvas.removeEventListener('dragleave',clear)
      canvas.removeEventListener('drop',drop)
      canvas.removeEventListener('pointerdown',down,true)
      canvas.removeEventListener('pointermove',move,true)
      canvas.removeEventListener('pointerup',up,true)
      canvas.removeEventListener('pointercancel',cancel)
      window.removeEventListener('dragend',clear)
    }
  },[scene,camera,canvas])
  return null
}

export function OrbitSpace(props:Omit<Props,'target'>){
  const [target,highlight]=useState<string>()
  const {camera,size,invalidate}=useThree()
  // The star field extends beneath the toolbar and dock. Fit the interactive
  // objects to the clear area between them.
  const height=Math.max(1,size.height-270)
  const {compact,zoom}=framing(projects.length,size.width,height)
  const world=useMemo(()=>layout(projects.length,compact),[compact,projects.length])
  const bank=useRef(0)
  useLayoutEffect(()=>{
    camera.position.set(0,0,13)
    camera.zoom=zoom
    camera.lookAt(0,0,0)
    camera.updateProjectionMatrix()
    invalidate()
  },[camera,zoom,props.reset,invalidate])
  useLayoutEffect(()=>{
    if(props.paused&&matchMedia('(prefers-reduced-motion: reduce)').matches){
      while(world.advance()){ /* settle before first paint */ }
    }
    invalidate()
  },[world,props.paused,invalidate])
  useFrame((_,dt)=>{
    if(props.paused)return
    bank.current+=Math.min(dt,0.06)
    while(bank.current>=world.step){world.advance();bank.current-=world.step}
  },-1)
  return <>
    <Backdrop/>
    <OrbitControls key={props.reset} enablePan={false} minZoom={zoom*0.5} maxZoom={zoom*3.5}/>
    <DragTargets {...props} highlight={highlight}/>
    {projects.map((project,i)=><Planet key={project.id} project={project} body={world.bodies[i]}
      active={props.active.filter(j=>j.goal===project.id)} paused={props.paused} choose={props.choose} target={target}/>)}
  </>
}
