import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Shape, type Group } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { phaseColors, nightColors, type Floor } from './data'
import { SceneLabel } from './SceneLabel'
import { floorStep as step } from './coordination'
const tau = Math.PI * 2

// Each phase is a physically separate solid. Its curved wall carries a row of
// individual panes merged into one geometry, shared by all phases on this floor.
function sector(radius:number, angle:number, level:number,dark:boolean) {
  const outline = new Shape()
  outline.absarc(0,0,radius,-Math.PI/2-angle/2,-Math.PI/2+angle/2,false)
  if (angle < tau) outline.lineTo(0,0)
  outline.closePath()
  const slab = new ExtrudeGeometry(outline,{
    depth:step-0.056, bevelThickness:0.01, bevelSize:0.008, bevelSegments:2, curveSegments:16,
  })
  slab.rotateX(-Math.PI/2)
  const count = Math.max(2, Math.round(radius*angle/0.25))
  const span = angle/count
  const panes = Array.from({length:count},(_,i)=>{
    const r = radius+0.012
    const pane = new CylinderGeometry(r,r,step-0.17,5,1,true,
      -angle/2 + span*(i+0.06),span*0.88)
    if (dark) {
      // Repeatable window brightness keeps the skyline stable when a floor moves.
      const light=[1,.44,.75,.22,.32,.86,.52][(i+level*3)%7]
      const rgb = new Float32Array(pane.attributes.position.count*3).fill(light)
      pane.setAttribute('color',new Float32BufferAttribute(rgb,3))
    }
    return pane
  })
  const windows = mergeGeometries(panes)
  panes.forEach(g=>g.dispose())
  return {slab, windows}
}

type Props = {
  floor:Floor; radius:number; level:number; count:number; paused:boolean
  dark:boolean; lifted:boolean; onSelect:()=>void
}

export function PhaseDeck({floor, radius, level, count, lifted, paused, dark, onSelect}:Props) {
  const [hover, setHover] = useState<number|null>(null)
  const ref = useRef<Group>(null)
  const angle = tau/floor.phases.length
  const {slab,windows} = useMemo(()=>sector(radius,angle,level,dark),[radius,angle,level,dark])
  useEffect(()=>()=>{slab.dispose();windows.dispose()},[slab,windows])
  const y = 0.19 + step*level
  const destination = lifted ? 0.36 + step*count : y
  useFrame((s,dt)=>{
    if (!ref.current) return
    const diff = destination - ref.current.position.y
    if (paused || Math.abs(diff)<0.002) ref.current.position.y = destination
    else {
      ref.current.position.y += diff*(1-Math.exp(-Math.min(dt,0.06)*15))
      s.invalidate()
    }
  })
  return <>
    {lifted && <group position-y={y}>
      <mesh position-y={0.02}>
        <cylinderGeometry args={[radius,radius,0.04,64]}/>
        <meshStandardMaterial color="#687684"/>
      </mesh>
      {Array.from({length:10},(_,i)=>
        <mesh key={i} position={[radius*0.89*Math.sin(tau*i/10),step/2,radius*0.89*Math.cos(tau*i/10)]}>
          <cylinderGeometry args={[0.027,0.027,step+0.05,8]}/>
          <meshStandardMaterial color="#506074"/>
        </mesh>)}
    </group>}
    <group ref={ref} position-y={y}>
      {floor.phases.map((phase,i)=>{
        const color = (dark ? nightColors : phaseColors)[phase.status]
        const hot = hover===i
        const gap = (lifted?0.086:0.021)+(hot?0.045:0)
        return <group key={i} rotation-y={Math.PI-angle*(i+0.5)}>
          <group position={[0,hot?0.035:0,gap]}
            onPointerOver={e=>{e.stopPropagation();setHover(i)}}
            onPointerOut={()=>setHover(v=>v===i?null:v)}
            onClick={e=>{e.stopPropagation(); if(e.delta<5) onSelect()}}>
            <mesh castShadow receiveShadow geometry={slab}>
              <meshStandardMaterial attach="material-0" color={color} roughness={0.55} emissive={color} emissiveIntensity={dark ? .15 : 0}/>
              <meshStandardMaterial attach="material-1" color={hot?'#fff2ad':dark?'#263351':'#fffdf6'} roughness={0.47}/>
            </mesh>
            <mesh geometry={windows} position-y={(step-0.056)/2}>
              {dark ? <meshBasicMaterial vertexColors color={hot?'#ffedaf':color} toneMapped={false}/> :
                <meshStandardMaterial color={color} roughness={0.26} metalness={0.14} emissive={color} emissiveIntensity={hot?0.35:0.08}/>}
            </mesh>
            {hot && <SceneLabel position={[0,step+0.44,radius*0.78]} layer={7}>
              <div className="phase-tip">
                {floor.name} · {i+1}. {phase.name} · {phase.status}
              </div>
            </SceneLabel>}
          </group>
        </group>
      })}
    </group>
  </>
}
