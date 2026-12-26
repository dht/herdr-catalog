import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Grid, OrbitControls } from '@react-three/drei'
import type { Group } from 'three'
import { bindCompanyDrops, createCompanyPicker, type CityTarget } from './interactions'
import { companySites } from './layout'
import { ProjectDistrict, TransitBridge } from './molecules'
import type { CompanyCityProps } from './types'

/** Use inside an existing orthographic R3F canvas. This includes camera controls. */
export function CompanyWorld({
  workers, projects, sites = companySites, selected, paused, onWorker, onProject, onDropWorker, onDropTicket, onDropTemplate, onFps,
}: CompanyCityProps) {
  const {camera, size, gl} = useThree()
  const districts = useRef<Group>(null)
  const [target, setTarget] = useState<CityTarget | null>(null)
  const stats = useRef({frames: 0, time: 0})
  const zoom = Math.min(size.width / 14.2, size.height / 8.85)
  useFrame((_, dt) => {
    const s = stats.current
    s.frames++
    s.time += dt
    if (s.time >= 1) {
      onFps?.(Math.round(s.frames / s.time))
      s.frames = s.time = 0
    }
  })
  useLayoutEffect(() => {
    camera.zoom = zoom
    camera.updateProjectionMatrix()
  }, [camera, zoom])
  useEffect(() => {
    const container = gl.domElement.parentElement
    if (!container || !districts.current || (!onDropWorker && !onDropTicket && !onDropTemplate)) {
      setTarget(null)
      return
    }
    return bindCompanyDrops(container, {
      pick: createCompanyPicker(camera, districts.current, gl.domElement),
      workers, onDropWorker, onDropTicket, onDropTemplate,
      onTarget: next => setTarget(prev => prev?.project === next?.project && prev?.worker === next?.worker ? prev : next),
    })
  }, [gl, camera, onDropWorker, onDropTicket, onDropTemplate, workers])
  useEffect(() => {
    if (!onDropTemplate) setTarget(null)
  }, [!!onDropTemplate])

  return <>
    <hemisphereLight intensity={1.72} color="#e6f1ff" groundColor="#7481ba"/>
    <directionalLight position={[-5,9,4]} intensity={2.15} color="#fffaff"/>
    <directionalLight position={[5,5,-6]} intensity={1.75} color="#99c7ff"/>
    <Grid args={[52,52]} position-y={-.85} cellSize={.66} sectionSize={3.3}
      cellColor="#243d5c" sectionColor="#315273" cellThickness={.51} sectionThickness={.84}
      fadeFrom={0} fadeDistance={12} fadeStrength={1.6}/>
    {sites.length > 1 && sites.slice(0, sites.length === 2 ? 1 : sites.length).map((site, i) =>
      <TransitBridge key={i} from={site} to={sites[(i + 1) % sites.length]} phase={i * .32} paused={paused}/>)}
    <group ref={districts}>
      {sites.map((site, i) => <ProjectDistrict key={i} site={site} index={i}
        title={projects[i] || 'Project ' + (i + 1)} workers={workers} selected={selected}
        onWorker={onWorker} onProject={onProject} paused={paused} target={target}/>)}
    </group>
    <OrbitControls makeDefault target={[0,.64,0]} enablePan={false} minZoom={zoom*.68}
      maxZoom={zoom*3.1} minPolarAngle={.28} maxPolarAngle={1.28} dampingFactor={.13}/>
  </>
}

export function CompanyCity(props: CompanyCityProps) {
  return <div style={{width:'100%',height:'100%',position:'relative',isolation:'isolate',overflow:'hidden',
    background:'radial-gradient(ellipse at 50% 50%, #182e48 0%, #0c182b 63%, #080f1d 100%)'}}>
    <Canvas orthographic flat dpr={[1,1.6]} camera={{position:[0,14.64,20],near:.1,far:80}}
      fallback={<p>Enable WebGL 2 to explore the city.</p>}>
      <CompanyWorld {...props}/>
    </Canvas>
  </div>
}
