import type { CompanySite } from './types'

export const companySites: readonly CompanySite[] = [
  { x: -3.57, z: 1.82, color: '#50f8d1', glass: '#155767', roof: 3.52 },
  { x: 0, z: -2.68, color: '#ffbe61', glass: '#724535', roof: 2.83 },
  { x: 3.57, z: 1.82, color: '#bc9bff', glass: '#534985', roof: 3.1 },
]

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
