import { useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import type { Group } from 'three'
import { SceneLabel } from './SceneLabel'
import { sites } from './data'
import { cityZoom, command } from './coordination'

type Props = {
  paused:boolean
  dark:boolean
  overview:boolean
  onOverview:()=>void
}

const violet='#6556cc', gold='#ffad3a', shell='#fffaf0', dark='#172039', mint='#92ffdf'
const ignore=()=>{}

export function Orchestrator(props:Props){
  const [hover,setHover]=useState(false)
  const face=useRef<Group>(null)
  const rotor=useRef<Group>(null)
  const clock=useRef(0)
  const size=useThree(s=>s.size)
  const zoom=cityZoom(size.width,size.height,sites)
  useFrame(({camera},dt)=>{
    if(!face.current||!rotor.current)return
    face.current.quaternion.copy(camera.quaternion)
    if(props.paused)return
    clock.current+=Math.min(dt,.05)
    face.current.position.y=Math.sin(clock.current*2.2)*.048
    rotor.current.rotation.z=clock.current*.8
  })
  const bright=props.overview||hover
  return <>
    <group position={[command[0],0,command[2]]} onClick={e=>{
      e.stopPropagation()
      if(e.delta<5)props.onOverview()
    }}>
      {props.dark&&<pointLight position={[0,1,1.2]} color="#baa5ff" intensity={2.2} distance={3}/>}
      <mesh position-y={.07} receiveShadow castShadow>
        <cylinderGeometry args={[.94,.99,.14,64]}/><meshStandardMaterial color={dark}/>
      </mesh>
      <mesh position-y={.145} receiveShadow>
        <cylinderGeometry args={[.86,.92,.05,64]}/><meshStandardMaterial color={violet}/>
      </mesh>
      {[.76,.55].map(radius=><mesh key={radius} position-y={.172} rotation-x={-Math.PI/2}>
        <ringGeometry args={[radius-.024,radius,64]}/><meshBasicMaterial color={bright?mint:'#d6ceff'}/>
      </mesh>)}
      <mesh position-y={.36}>
        <cylinderGeometry args={[.23,.39,.4,36]}/><meshStandardMaterial color={dark}/>
      </mesh>
    </group>
    <group position={[...command]}>
      <group ref={face}>
        <group onClick={e=>{e.stopPropagation();if(e.delta<5)props.onOverview()}}
          onPointerOver={e=>{e.stopPropagation();setHover(true)}} onPointerOut={()=>setHover(false)}>
          <group rotation-x={-.23}>
            <RoundedBox castShadow args={[1.06,.8,.72]} radius={.24} smoothness={3}>
              <meshStandardMaterial color={shell} roughness={.26}/>
            </RoundedBox>
            <RoundedBox args={[.89,.51,.19]} radius={.094} smoothness={3} position={[0,-.025,.305]}>
              <meshStandardMaterial color={dark} roughness={.19} metalness={.24}/>
            </RoundedBox>
            {[-1,1].map(side=><group key={side}>
              <mesh position={[-.13,side*.06-.022,.408]} rotation-z={side*-.78}>
                <capsuleGeometry args={[.034,.164,4,10]}/>
                <meshBasicMaterial color={mint} toneMapped={false}/>
              </mesh>
              <mesh position={[.57*side,.02,0]} rotation-z={Math.PI/2}>
                <cylinderGeometry args={[.191,.191,.154,28]}/>
                <meshStandardMaterial color={violet} roughness={.27}/>
              </mesh>
              <mesh position={[.584*side,.18,0]} rotation-z={-side*.27}>
                <capsuleGeometry args={[.035,.33,5,12]}/>
                <meshStandardMaterial color={gold}/>
              </mesh>
              <mesh position={[.635*side,.37,0]}>
                <sphereGeometry args={[.072,16,10]}/>
                <meshBasicMaterial color={bright?mint:gold}/>
              </mesh>
            </group>)}
            <mesh position={[.135,-.12,.41]} rotation-z={Math.PI/2}>
              <capsuleGeometry args={[.033,.173,4,10]}/>
              <meshBasicMaterial color={mint} toneMapped={false}/>
            </mesh>
            <mesh position-y={-.46}>
              <cylinderGeometry args={[.31,.215,.19,32]}/>
              <meshStandardMaterial color={violet}/>
            </mesh>
            <mesh position-y={-.565}>
              <cylinderGeometry args={[.2,.16,.058,32]}/>
              <meshBasicMaterial color={mint} toneMapped={false}/>
            </mesh>
          </group>
        </group>
        <group rotation-x={1.25} rotation-y={-.21}>
          <group ref={rotor}>
            <mesh raycast={ignore}>
              <torusGeometry args={[.872,.014,7,72]}/>
              <meshBasicMaterial color={bright?'#6041dc':'#988ce6'}/>
            </mesh>
            {[-1,1].map(sign=><mesh key={sign} position-x={sign*.872} raycast={ignore}>
              <octahedronGeometry args={[.086]}/><meshStandardMaterial color={gold}/>
            </mesh>)}
          </group>
        </group>
        <SceneLabel position={[0,-1.03,0]} layer={3}>
          <button className="command-label" aria-pressed={props.overview} aria-label="Codex orchestrator overview"
            title="Codex · All sites" onClick={props.onOverview}>
            Codex{zoom>56&&<span>Orchestrator</span>}
          </button>
        </SceneLabel>
      </group>
    </group>
  </>
}
