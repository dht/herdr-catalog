import { useEffect, useMemo } from 'react'
import { DistrictGlow, Model, ProjectSign } from '../atoms'
import { buildProjectModel, buildWorkSite, buildWorkerModel, milestoneRoof } from '../geometry'
import type { CityTarget } from '../interactions'
import { workerRoles } from '../layout'
import type { CompanySelection, CompanySite, CompanyWorker, ProjectProgress } from '../types'
import { WorkerBot } from './WorkerBot'

export type ProjectDistrictProps = CompanySelection & {
  index: number
  site: CompanySite
  title: string
  workers: readonly CompanyWorker[]
  progress?: ProjectProgress
  grid?: boolean
  progressBars?: boolean
  workbenches?: boolean
  paused?: boolean
  target?: CityTarget | null
}

export function ProjectDistrict({
  index, site, title, workers, progress, progressBars, workbenches, grid, selected, onWorker, onProject, target, paused,
}: ProjectDistrictProps) {
  const team = workers.filter(w => w.project === index)
  const active = target ? target.project === index : team.some(w => w.id === selected)
  const parts = useMemo(() => workbenches ? buildWorkSite(site, progress ?? [])
    : buildProjectModel(site, index, progress), [site, index, progress, workbenches])
  // A change in roster size only changes placement. All bots of a role share one mesh pair.
  const occupied = team.length > 0
  const models = useMemo(() => occupied ? workerRoles.map(role => buildWorkerModel(role, site.color)) : [], [site.color, occupied])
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
    <ProjectSign site={site} progress={progress} progressBars={progressBars} grid={grid} roof={workbenches ? 2.08 : progress?.length ? milestoneRoof(progress) : undefined}
      index={index} title={title} active={active} onSelect={() => onProject(index)}/>
    {team.map((worker, slot) => {
      const variant = workerRoles.findIndex(role => role === worker.role)
      return <WorkerBot key={worker.id} worker={worker} docked={workbenches} slot={slot} count={team.length}
        active={selected === worker.id || target?.worker === worker.id} color={site.color}
        parts={models[Math.max(0, variant)]} onWorker={onWorker} paused={paused}/>
    })}
  </group>
}
