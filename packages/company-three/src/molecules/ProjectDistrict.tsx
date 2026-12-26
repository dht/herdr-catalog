import { useEffect, useMemo } from 'react'
import { DistrictGlow, Model, ProjectSign } from '../atoms'
import { buildDistrictModel, buildWorkerModel } from '../geometry'
import type { CityTarget } from '../interactions'
import { workerRoles } from '../layout'
import type { CompanySelection, CompanySite, CompanyWorker } from '../types'
import { WorkerBot } from './WorkerBot'

export type ProjectDistrictProps = CompanySelection & {
  index: number
  site: CompanySite
  title: string
  workers: readonly CompanyWorker[]
  paused?: boolean
  target?: CityTarget | null
}

export function ProjectDistrict({
  index, site, title, workers, selected, onWorker, onProject, target, paused,
}: ProjectDistrictProps) {
  const team = workers.filter(w => w.project === index)
  const active = target ? target.project === index : team.some(w => w.id === selected)
  const parts = useMemo(() => buildDistrictModel(site, index % 3), [site, index])
  // A change in roster size only changes placement. All bots of a role share one mesh pair.
  const models = useMemo(() => workerRoles.map(role => buildWorkerModel(role, site.color)), [site.color])
  useEffect(() => () => {
    for (const part of parts) part.dispose()
  }, [parts])
  useEffect(() => () => {
    for (const pair of models) for (const part of pair) part.dispose()
  }, [models])

  return <group position={[site.x,0,site.z]} userData={{district:index}}
    onClick={e => { e.stopPropagation(); if (e.delta < 6) onProject(index) }}>
    <Model parts={parts}/>
    <DistrictGlow color={site.color} active={active}/>
    <ProjectSign site={site} index={index} title={title} active={active} onSelect={() => onProject(index)}/>
    {team.map((worker, slot) => {
      const variant = workerRoles.findIndex(role => role === worker.role)
      return <WorkerBot key={worker.id} worker={worker} slot={slot} count={team.length}
        active={selected === worker.id || target?.worker === worker.id} color={site.color}
        parts={models[Math.max(0, variant)]} onWorker={onWorker} paused={paused}/>
    })}
  </group>
}
