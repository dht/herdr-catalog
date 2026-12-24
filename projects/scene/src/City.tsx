import { useEffect, useLayoutEffect, useState } from 'react'
import { useThree } from '@react-three/fiber'
import { Grid, OrbitControls } from '@react-three/drei'
import { Raycaster, Vector2 } from 'three'
import { Builder } from './Builder'
import { WorkBadges, supportLabel } from './WorkBadges'
import { SceneLabel } from './SceneLabel'
import { PhaseDeck } from './PhaseDeck'
import { Orchestrator } from './Orchestrator'
import { cityZoom, eye, roof, siteMarker, target } from './coordination'
import { sites, people, type Site } from './data'

type CityProps = {
  dark: boolean
  selected: string|null
  onSelect: (floor:string|null)=>void
  assignments: Record<string,string|null>
  onAssign: (person:string, site:string|null)=>void
  reset: number
  paused: boolean
  overview: boolean
  onOverview: ()=>void
}

function SiteTower({site,index,selected,onSelect,assignments,onAssign,paused,dark}:CityProps & {site:Site;index:number}) {
  const {id,radius:r,position:[x,z],floors}=site
  const [drag,setDrag]=useState(false)
  const size=useThree(s=>s.size)
  const zoom=cityZoom(size.width,size.height,sites)
  const short = id==='clay-ecosystem'?'Clay':id==='workspace'?'Workspace':site.name.split(' ')[0]
  const team=people.filter(person=>assignments[person.id]===id)
  const active=floors.some(f=>f.id===selected)
  const height=roof(site,active)
  const inspect=()=>onSelect(active?null:floors.at(-1)?.id??null)
  const accent=drag?'#ff994c':active?(dark?'#93efff':'#4165f0'):(dark?'#49658c':'#8e9dab')

  return <group userData={{site:id}} position={[x,0,z]}
    onClick={e=>{e.stopPropagation();if(e.delta<5) inspect()}}>
    <mesh castShadow receiveShadow position-y={0.067}>
      <cylinderGeometry args={[r+0.16,r+0.21,0.13,72]}/>
      <meshStandardMaterial color={dark?'#263c5d':'#fcfaf2'}/>
    </mesh>
    <mesh position-y={0.139}>
      <cylinderGeometry args={[r+0.08,r+0.09,0.045,72]}/>
      <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={dark ? .36 : 0}/>
    </mesh>
    <mesh rotation-x={-Math.PI/2} position-y={0.009}>
      <ringGeometry args={[r+0.265,r+(drag||active?0.34:0.29),96]}/>
      <meshBasicMaterial color={accent}/>
    </mesh>
    {floors.map((floor,i)=><PhaseDeck dark={dark} key={floor.id} floor={floor} level={i}
      count={floors.length} radius={r} lifted={selected===floor.id} paused={paused}
      onSelect={()=>onSelect(selected===floor.id?null:floor.id)}/>)}
    {team.map((person,i)=>{
      const scale=Math.min(1.05,2.1*r/team.length)
      return <group key={person.id} position={[(i-(team.length-1)/2)*scale,height+0.79*scale,-r*0.51]}
        scale={scale} rotation-y={-0.39}>
        <Builder role={person.role} color={person.color} paused={paused}/>
      </group>
    })}
    <SceneLabel position={siteMarker(site,active)} layer={4}>
      <button className={'marker'+(active||drag?' active':'')} onClick={inspect} aria-label={'Inspect '+site.name+', '+supportLabel(team)}
        title={site.name} onDragOver={e=>{e.preventDefault();setDrag(true)}}
        onDragLeave={()=>setDrag(false)} onDrop={e=>{
          e.preventDefault()
          setDrag(false)
          const person=e.dataTransfer.getData('text/plain')
          if(people.some(p=>p.id===person)) onAssign(person,id)
        }}>
        <span>{index+1}</span>{zoom<42?'':zoom<65?short:site.name}
        {team.length>0&&<WorkBadges team={team}/>}
      </button>
    </SceneLabel>
  </group>
}

// HTML drag events bypass Fiber's pointer system. Raycast the visible meshes
// with the current orbit camera so a drop lands on the nearest construction site.
function DropTargets({onAssign}: Pick<CityProps,'onAssign'>) {
  const canvas=useThree(s=>s.gl.domElement)
  const camera=useThree(s=>s.camera)
  const scene=useThree(s=>s.scene)
  const [target,setTarget]=useState<Site>()
  useEffect(()=>{
    const ray=new Raycaster()
    const point=new Vector2()
    function hit(event:DragEvent) {
      const rect=canvas.getBoundingClientRect()
      point.set(2*(event.clientX-rect.left)/rect.width-1,1-2*(event.clientY-rect.top)/rect.height)
      ray.setFromCamera(point,camera)
      const result=ray.intersectObjects(scene.children.filter(o=>o.userData.site),true)[0]
      if(!result) return undefined
      let mesh=result.object
      while(mesh.parent && !mesh.userData.site) mesh=mesh.parent
      return sites.find(s=>s.id===mesh.userData.site)
    }
    function over(event:DragEvent) {
      const site=hit(event)
      if(site) event.preventDefault()
      setTarget(site)
    }
    function leave(){setTarget(undefined)}
    function drop(event:DragEvent) {
      event.preventDefault()
      leave()
      const site=hit(event)
      const id=event.dataTransfer?.getData('text/plain')
      if(site && id && people.some(p=>p.id===id)) onAssign(id,site.id)
    }
    canvas.addEventListener('dragover',over)
    canvas.addEventListener('dragleave',leave)
    canvas.addEventListener('drop',drop)
    window.addEventListener('dragend',leave)
    return ()=>{
      canvas.removeEventListener('dragover',over)
      canvas.removeEventListener('dragleave',leave)
      canvas.removeEventListener('drop',drop)
      window.removeEventListener('dragend',leave)
    }
  },[canvas,camera,scene,onAssign])
  return target && <mesh position={[target.position[0],0.02,target.position[1]]} rotation-x={-Math.PI/2}>
    <ringGeometry args={[target.radius+0.23,target.radius+0.39,96]}/>
    <meshBasicMaterial color="#ff813d"/>
  </mesh>
}

export function City(props:CityProps) {
  const {dark}=props
  const {width,height}=useThree(s=>s.size)
  const zoom=cityZoom(width,height,sites)
  return <>
    <hemisphereLight intensity={dark ? .92 : 1.72} color={dark?'#adceff':'white'} groundColor={dark?'#443764':'#d6dded'}/>
    <directionalLight position={[-5,11,6]} intensity={dark ? 1.76 : 2.3} color={dark?'#ccdcff':'white'} castShadow shadow-mapSize={[2048,2048]}
      shadow-camera-left={-8} shadow-camera-right={8} shadow-camera-top={9} shadow-camera-bottom={-8}
      shadow-bias={-0.0004} shadow-normalBias={0.017}/>
    <directionalLight position={[5,4,-5]} intensity={dark ? 2.15 : 1.1} color={dark?'#aa9bff':'#e2ecff'}/>
    <Grid args={[60,60]} cellSize={0.5} sectionSize={2} cellThickness={0.6} sectionThickness={1.2}
      cellColor={dark?'#263b59':'#c7c9c8'} sectionColor={dark?'#39547b':'#b5babd'} fadeFrom={0} fadeDistance={10} fadeStrength={1.4}/>
    <mesh rotation-x={-Math.PI/2} position-y={0.002} receiveShadow>
      <planeGeometry args={[60,60]}/><shadowMaterial transparent opacity={dark ? .55 : .21} color={dark?'#030816':'#263b57'}/>
    </mesh>
    {sites.map((site,index)=><SiteTower {...props} site={site} index={index} key={site.id}/>)}
    <Orchestrator dark={dark} paused={props.paused} overview={props.overview} onOverview={props.onOverview}/>
    <DropTargets onAssign={props.onAssign}/>
    <Camera key={props.reset+':'+zoom} zoom={zoom}/>
  </>
}

function Camera({zoom}:{zoom:number}) {
  const camera=useThree(s=>s.camera)
  useLayoutEffect(()=>{
    camera.position.set(...eye)
    camera.zoom=zoom
    camera.lookAt(...target)
    camera.updateProjectionMatrix()
  },[camera,zoom])
  return <OrbitControls makeDefault target={[...target]} enablePan={false}
    minZoom={zoom*0.65} maxZoom={zoom*2.7} maxPolarAngle={Math.PI*0.46} minPolarAngle={0.13}/>
}
