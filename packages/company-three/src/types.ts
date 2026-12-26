import type { BufferGeometry } from 'three'

export type CompanyWorker = {
  id: string
  name: string
  role: string
  template?: string
  taskTitle?: string
  project: number
  status: string
}

export type CompanySite = {
  x: number
  z: number
  color: string
  glass: string
  roof: number
}

/** The first mesh receives light. The second has unlit vertex colors. */
export type ModelParts = readonly [shell: BufferGeometry, lights: BufferGeometry]

export type CompanySelection = {
  selected: string
  onWorker: (id: string) => void
  onProject: (index: number) => void
}

export type CompanyDrops = {
  onDropTemplate?: (template: string, project: number) => void
  onDropWorker?: (workerId: string, project: number) => void
  onDropTicket?: (ticketId: string, workerId: string) => void
}

export type ProjectProgress = readonly {title: string; status: string}[]

export type CompanyCityProps = CompanySelection & CompanyDrops & {
  workers: readonly CompanyWorker[]
  projects: readonly string[]
  sites?: readonly CompanySite[]
  progress?: readonly ProjectProgress[]
  progressBars?: boolean
  workbenches?: boolean
  onRobotDrop?: (workerId: string, project: number) => void
  onFps?: (fps: number) => void
  paused?: boolean
}
