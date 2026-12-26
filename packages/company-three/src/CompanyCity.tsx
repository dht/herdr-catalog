import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Grid, OrbitControls } from '@react-three/drei'
import type { Group } from 'three'
import { bindCompanyDrops, bindRobotDrag, createCompanyPicker, type CityTarget } from './interactions'
import { cityLayout, companySites } from './layout'
import { milestoneRoof } from './geometry'
import { ProjectDistrict } from './molecules'
import type { CompanyCityProps } from './types'

/** Use inside an existing orthographic R3F canvas. This includes camera controls. */
export function CompanyWorld({
  workers, projects, sites: custom, progress, progressBars, workbenches, onRobotDrop, selected, paused, onWorker, onProject, onDropWorker, onDropTicket, onDropTemplate, onFps,
}: CompanyCityProps) {
  const {camera, size, gl} = useThree()
  const districts = useRef<Group>(null)
  const [target, setTarget] = useState<CityTarget | null>(null)
  // The host refreshes callbacks with each FPS sample. Keep pointer capture
  // through those renders, but cancel it when the roster or permissions change.
  const robot = useRef({onRobotDrop, onWorker})
  useLayoutEffect(() => { robot.current = {onRobotDrop, onWorker} })
  const stats = useRef({frames: 0, time: 0})
  const {sites, width, height, radius} = useMemo(() => cityLayout(projects.length, custom), [projects.length, custom])
  // Keep the outer roof signs clear of the overlay controls in the top corners.
  const availableHeight = radius ? Math.max(size.height * .75, size.height - 110) : size.height
  const rearLift = !workbenches && sites === companySites && progress?.[1]?.length
    ? Math.max(0, milestoneRoof(progress[1]) - sites[1].roof) : 0
  const zoom = Math.min(size.width / width, availableHeight / (height + 2 * rearLift))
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
    if (radius > 0) {
      // Orthographic distance is independent of zoom. Keep the grid inside both clipping planes.
      const offset = camera.position.clone()
      offset.y -= .64
      if (offset.length() <= radius) {
        camera.position.copy(offset.setLength(radius + 1))
        camera.position.y += .64
      }
      camera.far = Math.max(camera.far, camera.position.length() + radius + 2)
    }
    camera.zoom = zoom
    camera.updateProjectionMatrix()
  }, [camera, zoom, radius])
  useEffect(() => {
    const canvas = gl.domElement
    if (!districts.current || !onRobotDrop) return
    return bindRobotDrag(canvas, {
      workers, pick: createCompanyPicker(camera, districts.current, canvas),
      onWorker: id => robot.current.onWorker(id),
      onRobotDrop: (id, project) => robot.current.onRobotDrop?.(id, project),
      onTarget: next => setTarget(prev => prev?.project === next?.project ? prev : next),
    })
  }, [gl, camera, workers, !!onRobotDrop])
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
    <Grid args={[Math.max(52,radius*2),Math.max(52,radius*2)]} position-y={-.85} cellSize={.66} sectionSize={3.3}
      cellColor="#243d5c" sectionColor="#315273" cellThickness={.51} sectionThickness={.84}
      fadeFrom={0} fadeDistance={Math.max(12, radius*1.35)} fadeStrength={1.6}/>
    <group ref={districts}>
      {sites.map((site, i) => <ProjectDistrict key={i} site={site} index={i}
        progress={progress?.[i]} progressBars={progressBars} workbenches={workbenches} grid={radius > 0}
        title={projects[i] || 'Project ' + (i + 1)} workers={workers} selected={selected}
        onWorker={onWorker} onProject={onProject} paused={paused} target={target}/>)}
    </group>
    <OrbitControls makeDefault target={[0,.64,0]} enablePan={radius > 0} minZoom={zoom*.68}
      maxZoom={zoom*Math.max(3.1,width/7)} minPolarAngle={.28} maxPolarAngle={1.28} dampingFactor={.13}/>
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
