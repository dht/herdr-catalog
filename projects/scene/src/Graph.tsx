import { useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { mount } from './mount'
import { SceneMeter } from './SceneMeter'
import { Network } from './Network'
import { items } from './graphData'
import './graph.css'

function Graph() {
  const [selected, select] = useState<string>()
  return <main aria-label="Work graph">
    <Canvas orthographic frameloop="demand" dpr={[1,2]}
      camera={{position:[0,0,500],zoom:1,near:0.1,far:1200}}
      onPointerMissed={()=>select(undefined)} fallback={<p>This graph needs WebGL 2.</p>}>
      <SceneMeter/>
      <Network nodes={items} selected={selected} select={select}/>
    </Canvas>
  </main>
}

mount(<Graph/>)
