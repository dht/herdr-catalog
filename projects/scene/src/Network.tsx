import { useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { SceneLabel } from './SceneLabel'
import { MapControls } from '@react-three/drei'
import { Group, LineSegments } from 'three'
import { branch, layout, palette, radii, type Item } from './graphData'

type Props = { nodes: Item[]; selected?: string; select: (id?: string) => void }

export function Network({nodes, selected, select}: Props) {
  const {width, height} = useThree(s => s.size)
  const target = useMemo(() => layout(nodes, width, height), [nodes, width, height])
  const refs = useRef(new Map<string, Group>())
  const segments = useRef<LineSegments>(null)
  const [hover, setHover] = useState('')
  const family = branch(nodes, selected)
  const links = nodes.filter(n => n.parent && nodes.some(p => p.id === n.parent))
  const points = useMemo(() => new Float32Array(links.length * 6), [links.length])
  const compact = width < 540 || height < 380
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

  useFrame(({invalidate}, dt) => {
    let moving = false
    for (const p of target) {
      const group = refs.current.get(p.id)
      if (!group) continue
      const dx = p.x - group.position.x, dy = p.y - group.position.y
      const step = reduced ? 1 : 1 - Math.exp(-Math.min(dt, 0.075) * 9)
      group.position.x += dx * step
      group.position.y += dy * step
      moving ||= Math.abs(dx) + Math.abs(dy) > 0.1
    }
    if (segments.current) {
      const positions = segments.current.geometry.attributes.position
      links.forEach((n, i) => {
        const child = refs.current.get(n.id)!.position
        const parent = refs.current.get(n.parent!)!.position
        positions.setXYZ(i*2, child.x, child.y, -24)
        positions.setXYZ(i*2+1, parent.x, parent.y, -24)
      })
      positions.needsUpdate = true
    }
    if (moving) invalidate()
  })

  return <>
    <MapControls screenSpacePanning enableRotate={false} minZoom={0.45} maxZoom={3.5} />
    <ambientLight intensity={1.4}/>
    <directionalLight position={[-3,6,5]} intensity={2.1}/>
    <lineSegments ref={segments} frustumCulled={false}>
      <bufferGeometry key={points.length}>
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
      const label = target[index].label
      const major = type === 'Goal' || type === 'Effort'
      return <group key={id} ref={group => {if(group) refs.current.set(id,group); else refs.current.delete(id)}}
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
        {(label || active) && <SceneLabel position={[label?.[0] ?? 0,label?.[1] ?? -r-18,0]} layer={active ? 8 : 3}>
          <button className={'label'+(active?' picked':'')} title={title} onClick={()=>select(id)}>{title}</button>
        </SceneLabel>}
      </group>
    })}
  </>
}
