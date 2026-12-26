import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import type { Mesh } from 'three'
import type { CompanySite } from '../types'

export type TransitBridgeProps = { from: CompanySite; to: CompanySite; paused?: boolean; phase?: number }

export function TransitBridge({from: a, to: b, phase = 0, paused}: TransitBridgeProps) {
  const dx = b.x-a.x, dz = b.z-a.z, length = Math.hypot(dx,dz)
  const train = useRef<Mesh>(null)
  const clock = useRef(phase)
  useFrame((_,delta)=>{
    if(!paused) clock.current += Math.min(delta,.08)*.29
    if(train.current) train.current.position.z = (length-4.6)*(clock.current%1-.5)
  })
  if (length <= 4.6) return null
  return <group position={[(a.x+b.x)/2,-.21,(a.z+b.z)/2]} rotation-y={Math.atan2(dx,dz)}>
    <mesh><boxGeometry args={[.66,.13,length-4]}/><meshLambertMaterial color="#101d36"/></mesh>
    {[-1,1].map(s=><mesh key={s} position={[s*.276,.08,0]}>
      <boxGeometry args={[.043,.06,length-4]}/><meshBasicMaterial color={s<0?a.color:b.color}/>
    </mesh>)}
    <mesh ref={train} position-y={.095}>
      <boxGeometry args={[.12,.045,.29]}/><meshBasicMaterial color="#ddffff"/>
    </mesh>
  </group>
}
