import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import type { Group } from 'three'
import { Model, SceneLabel, WorkerRing } from '../atoms'
import { buildWorkerModel } from '../geometry'
import { workerColor, workerSlot } from '../layout'
import type { CompanyWorker, ModelParts } from '../types'

export type WorkerBotProps = {
  worker: CompanyWorker
  color: string
  slot?: number
  count?: number
  parts?: ModelParts
  active?: boolean
  docked?: boolean
  paused?: boolean
  onWorker: (id: string) => void
}

export function WorkerBot({
  worker, color: tint, slot = 0, count = 1, parts: shared, active = false, docked = false, paused, onWorker,
}: WorkerBotProps) {
  const [hover, setHover] = useState(false)
  const body = useRef<Group>(null)
  const actor = useRef<Group>(null)
  const time = useRef(slot * 2.35)
  const busy = worker.status === 'working'
  const color = workerColor(worker.status, tint)
  const {x, z, size} = workerSlot(slot, count)
  const parts = useMemo(() => shared ?? buildWorkerModel(worker.role, tint), [shared, worker.role, tint])
  useEffect(() => () => {
    if (!shared) for (const geometry of parts) geometry.dispose()
  }, [shared, parts])
  useFrame(({camera},delta)=>{
    if(!actor.current || !body.current) return
    if(!paused && !hover) time.current += Math.min(.08,delta)*(busy ? 2.35 : 1)
    const t = time.current
    if (docked) {
      // The model faces +Z. Turn towards the workpiece, even while orbiting.
      // Park idle robots on their rings. Only an actual job drives the motion.
      body.current.rotation.y = busy ? Math.atan2(-x, -.9-z) : -x*.65
      body.current.rotation.x = busy ? .19 + Math.sin(t*2.5)*.085 : 0
      body.current.position.y = 0
      return
    }
    actor.current.position.x = x+Math.sin(t*.96)*size*(busy ? .19 : .085)
    actor.current.position.z = z+Math.cos(t*.88)*size*.074
    body.current.position.y = .08+Math.sin(t*2.3)*.059
    body.current.rotation.y = Math.atan2(camera.position.x,camera.position.z)+Math.cos(t)*.19
    body.current.rotation.z = Math.sin(t*1.2)*.055
  })
  return <group ref={actor} userData={{worker: worker.id}} position={[x,.018,z]} scale={size}
    onPointerOver={e=>{e.stopPropagation();setHover(true)}}
    onPointerOut={()=>setHover(false)}
    onClick={e=>{e.stopPropagation();if(e.delta<6) onWorker(worker.id)}}>
    <WorkerRing active={active || hover} color={color}/>
    <group ref={body}>
      {docked && <>
        <mesh position={[0,.045,0]}>
          <cylinderGeometry args={[.18,.25,.09,12]}/>
          <meshLambertMaterial color="#3e526d"/>
        </mesh>
        {busy && <mesh position={[0,.22,.33]}>
          <boxGeometry args={[.42,.1,.24]}/>
          <meshBasicMaterial color={tint}/>
        </mesh>}
      </>}
      <group rotation-x={docked ? 0 : -.29}><Model parts={parts}/></group>
      <mesh position={[0,.59,-.15]}>
        <boxGeometry args={[.98,1.15,.78]}/><meshBasicMaterial visible={false}/>
      </mesh>
    </group>
    {(hover || active) && <SceneLabel layer={5} position={[0,1.53,0]}>
      <span style={{pointerEvents:'none',display:'block',padding:'4px 8px',borderRadius:6,color:'white',
        background:'#0b152aee',font:'600 11px system-ui',border:'1px solid '+color}}>{worker.name}{worker.template && ' · ' + worker.role}
        {docked && <span style={{display:'block',maxWidth:170,overflow:'hidden',whiteSpace:'nowrap',textOverflow:'ellipsis',marginTop:2,color:'#bfd2ed'}}>
          {worker.status}{worker.taskTitle && ' · ' + worker.taskTitle}
        </span>}</span>
    </SceneLabel>}
  </group>
}
