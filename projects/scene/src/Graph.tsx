import { useMemo, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { mount } from './mount'
import { SceneMeter } from './SceneMeter'
import { Network } from './Network'
import { graphItems } from './graphData'
import { useOverview } from './useOverview'
import './graph.css'

function Graph() {
  const {overview,notice}=useOverview()
  const items=useMemo(()=>graphItems(overview),[overview])
  const [selected, select] = useState<string>()
  return <main aria-label="Work graph">
    {notice}
    <Canvas orthographic frameloop="demand" dpr={[1,2]}
      camera={{position:[0,0,500],zoom:1,near:0.1,far:1200}}
      onPointerMissed={()=>select(undefined)} fallback={<p>This graph needs WebGL 2.</p>}>
      <SceneMeter/>
      <Network nodes={items} selected={items.some(n=>n.id===selected)?selected:undefined} select={select}/>
    </Canvas>
  </main>
}

mount(<Graph/>)
