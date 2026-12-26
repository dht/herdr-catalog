import { type ComponentRef, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { Canvas } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { Sculpture } from './Sculpture'
import './style.css'

function App() {
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null)

  return (
    <main>
      <Canvas
        shadows
        frameloop="demand"
        camera={{ position: [3.4, 2.35, 6], fov: 33 }}
        dpr={[1, 2]}
        fallback={<p>This scene needs WebGL 2.</p>}
        aria-label="A coral ring and a yellow ball balanced on a blue beam"
      >
        <hemisphereLight intensity={1.6} groundColor="#fce1ce" />
        <directionalLight
          castShadow
          position={[-3, 6, 4]}
          intensity={2.8}
          shadow-mapSize={[2048, 2048]}
          shadow-normalBias={0.01}
        />
        <Sculpture />
        <OrbitControls
          ref={controls}
          enablePan={false}
          minDistance={4}
          maxDistance={12}
          maxPolarAngle={Math.PI / 2}
        />
      </Canvas>
      <header>
        <small>Scratchpad / 01</small>
        <h1>Balance</h1>
      </header>
      <footer>
        <span>Drag to orbit · Scroll or pinch to zoom</span>
        <button onClick={() => controls.current?.reset()}>Reset view</button>
      </footer>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
