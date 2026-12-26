import type { CompanySite, ProjectProgress } from './types'

export const companySites: readonly CompanySite[] = [
  { x: -3.57, z: 1.82, color: '#50f8d1', glass: '#155767', roof: 3.52 },
  { x: 0, z: -2.68, color: '#ffbe61', glass: '#724535', roof: 2.83 },
  { x: 3.57, z: 1.82, color: '#bc9bff', glass: '#534985', roof: 3.1 },
]

/** Match the initial camera slope so rows leave space for roof signs and bot decks. */
const pitchX = 6.6
const pitchZ = 11.8
const projectedPitch = pitchZ * 14 / Math.hypot(14, 20)

export function cityLayout(projects: number, custom?: readonly CompanySite[]) {
  const bridges: [number, number][] = []
  if (custom || projects <= companySites.length) {
    const sites = custom ?? companySites
    for (let i = 1; i < sites.length; i++) bridges.push([i - 1, i])
    if (sites.length > 2) bridges.push([sites.length - 1, 0])
    return {sites, bridges, width: 14.2, height: 8.85, radius: 0}
  }
  const columns = Math.round(Math.sqrt(projects * 1.5))
  const rows = Math.ceil(projects / columns)
  const sites = Array.from({length: projects}, (_, i) => {
    const column = i % columns
    if (column > 0) bridges.push([i - 1, i])
    if (i >= columns) bridges.push([i - columns, i])
    return {
      ...companySites[i % companySites.length],
      x: (column - (columns - 1) / 2) * pitchX,
      z: (Math.floor(i / columns) - (rows - 1) / 2) * pitchZ,
    }
  })
  const width = columns * pitchX + 1
  const height = rows * projectedPitch + 1.6
  // Include the deck radius and tower height when orbiting past the nearest corner.
  const radius = Math.hypot((columns - 1) * pitchX, (rows - 1) * pitchZ) / 2 + 5
  return {sites, bridges, width, height, radius}
}

export function milestonePercent(progress: ProjectProgress) {
  if (!progress.length) return 0
  return 100 * progress.filter(m => m.status === 'done').length / progress.length
}

export function projectLabel(title: string, progress?: ProjectProgress) {
  if (!progress) return {count: '', tooltip: title}
  const count = progress.filter(m => m.status === 'done').length + '/' + progress.length
  const tooltip = [title + ' · ' + count, ...progress.map(m => m.title + ' · ' + m.status)].join('\n')
  return {count, tooltip}
}

export const workerRoles = ['Builder', 'Tester', 'Explorer', 'Lead', 'Owner', 'PR reviewer'] as const

export function workerColor(status: string, fallback: string) {
  switch (status) {
    case 'failed':
    case 'interrupted': return '#ff657d'
    case 'stopping': return '#ffb56b'
    case 'done': return '#77ffb1'
    default: return fallback
  }
}

/** The skyline occupies the back of each deck. Fit the team into rows on the front. */
export function workerSlot(slot: number, count: number) {
  if (!Number.isInteger(slot) || !Number.isInteger(count) || slot < 0 || slot >= count) {
    throw new RangeError('A worker slot must be within the team')
  }
  const columns = Math.min(count, Math.ceil(Math.sqrt(count * 3.6)))
  const rows = Math.ceil(count / columns)
  const row = Math.floor(slot / columns)
  const n = Math.min(columns, count - row * columns)
  const spread = rows === 1 ? 0.4 : row / (rows - 1)
  const stride = Math.min(1.2, (4.2 - spread * 1.35) / n)
  const x = stride * (slot % columns - (n - 1) / 2)
  const z = 0.46 + spread * 1.25 - 0.1 * x * x
  const size = Math.min(0.96, stride * 0.96, 1.85 / rows)
  return { x, z, size }
}
