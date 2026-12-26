import { useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { useThree } from '@react-three/fiber'
import { SceneLabel } from './SceneLabel'
import { MapControls } from '@react-three/drei'
import { branch, layout, palette, radii, type Item } from './graphData'

type Props = { nodes: Item[]; selected?: string; select: (id?: string) => void }

function fit(nodes:Item[],width:number,height:number) {
  const target = layout(nodes,width,height)
  const byId = new Map(target.map(p=>[p.id,p]))
  const points = new Float32Array(nodes.flatMap(({parent},i)=>{
    const from = parent && byId.get(parent)
    return from ? [from.x,from.y,-24,target[i].x,target[i].y,-24] : []
  }))
  return {target,points}
}

export function Network({nodes, selected, select}: Props) {
  const {width, height} = useThree(s => s.size)
  const canvas = useThree(s => s.gl.domElement)
  const controls = useRef<ComponentRef<typeof MapControls>>(null)
  const {target,points} = useMemo(() => fit(nodes,width,height), [nodes,width,height])
  const [hover, setHover] = useState('')
  const family = branch(nodes, selected)
  const compact = width < 540 || height < 380

  useLayoutEffect(()=>{
    const reset = () => controls.current?.reset()
    reset()
    canvas.addEventListener('dblclick',reset)
    return () => canvas.removeEventListener('dblclick',reset)
  },[canvas,width,height])

  return <>
    <MapControls ref={controls} screenSpacePanning enableRotate={false} minZoom={0.45} maxZoom={3.5}/>
    <ambientLight intensity={1.4}/>
    <directionalLight position={[-3,6,5]} intensity={2.1}/>
    <lineSegments frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[points, 3]} />
      </bufferGeometry>
      <lineBasicMaterial color="#877aa8"/>
    </lineSegments>
    {nodes.map((node, index) => {
      const {id, title, type} = node
      const active = id === selected || hover === id
      const dim = !active && !family.includes(node)
      const color = dim ? '#746b85' : palette[type]
      const r = radii[type] * (compact ? 0.77 : 1)
      const {x,y,label} = target[index]
      const inset = Math.max(0,width/2-(width<=540?62:98))
      const offsetX = Math.max(-inset,Math.min(inset,x))-x
      const offsetY = (y < -height/2+r+36 ? 1 : -1) * (r+18)
      const major = type === 'Goal' || type === 'Effort'
      return <group key={id} position={[x,y,0]}
        onClick={e => { e.stopPropagation(); if (e.delta < 5) select(id) }}
        onPointerOver={e => {e.stopPropagation();setHover(id)}} onPointerOut={()=>setHover('')}>
        <mesh>
          <sphereGeometry args={[r, 28, 18]}/>
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.29} roughness={0.28} toneMapped={false}/>
        </mesh>
        <mesh position-z={-1}>
          <circleGeometry args={[r+7, 48]}/>
          <meshBasicMaterial color={color} transparent opacity={active ? 0.32 : 0.12} />
        </mesh>
        {(active || major || type === 'Attention') && <mesh>
          <ringGeometry args={[r+4,r+(active ? 6.5 : 5),48]}/>
          <meshBasicMaterial color={active ? 'white' : color} transparent opacity={active ? 1 : 0.75}/>
        </mesh>}
        {(label || active) && <SceneLabel
          position={[label?.[0] ?? offsetX,label?.[1] ?? offsetY,0]} layer={active ? 8 : 3}>
          <button className={'label'+(active?' picked':'')} title={type==='Agent'?title+' · '+node.status:title} aria-pressed={selected===id} onClick={()=>select(id)}>{title}</button>
        </SceneLabel>}
      </group>
    })}
  </>
}
