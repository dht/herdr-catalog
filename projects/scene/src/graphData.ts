import source from '../../../herdr/data/state.json'

export const palette = {
  Goal: '#d0a3ff', Effort: '#67caff', Ticket: '#5ce7bb',
  Session: '#f8c46c', Attention: '#ff709d',
}
export const typeLabel = (type: string) => type === 'Goal' ? 'Epic' : type

export type Item = {
  id: string
  title: string
  type: keyof typeof palette
  parent?: string
  status?: string
  kind?: string
  doneWhen?: string
  next?: string
}

// Explicit types keep empty lists editable without TypeScript inferring never[].
type Base = Pick<Item, 'id' | 'title'>
const state: {
  goals: Base[]
  efforts: (Base & {goal: string})[]
  tickets: (Base & {effort: string})[]
  sessions: (Base & {ticket: string})[]
  attention: (Base & {target: string})[]
  history: {at:string; added:string[]}[]
} = source
export const sample = source.sample
export const items: Item[] = [
  ...state.goals.map(n => ({...n, type: 'Goal' as const})),
  ...state.efforts.map(n => ({...n, type: 'Effort' as const, parent: n.goal})),
  ...state.tickets.map(n => ({...n, type: 'Ticket' as const, parent: n.effort})),
  ...state.sessions.map(n => ({...n, type: 'Session' as const, parent: n.ticket})),
  ...state.attention.map(n => ({...n, type: 'Attention' as const, parent: n.target})),
]
export const history = state.history
export const last = history.length - 1

export function atFrame(frame: number) {
  if (frame >= last) return items
  const visible = new Set(history.slice(0, frame + 1).flatMap(day => day.added))
  return items.filter(n => visible.has(n.id))
}

export function branch(nodes: Item[], id?: string) {
  if (!id) return nodes
  const ids = new Set([id])
  for (const node of nodes) if (node.parent && ids.has(node.parent)) ids.add(node.id)
  return nodes.filter(n => ids.has(n.id))
}

export const radii = { Goal: 20, Effort: 15, Ticket: 10, Attention: 9, Session: 7 }

// Seed each family in its own sector, then settle springs and repulsion.
// Running this on timeline changes keeps the graph still while reading.
export function layout(nodes: Item[], width: number, height: number) {
  const roots = nodes.filter(n => !nodes.some(p => p.id === n.parent))
  const points = new Map<string, {x:number; y:number; angle:number}>()
  for (const node of nodes) {
    const parent = node.parent && points.get(node.parent)
    const siblings = parent ? nodes.filter(n => n.parent === node.parent) : roots
    const i = siblings.indexOf(node)
    const angle = parent
      ? parent.angle + (i - (siblings.length - 1) / 2) * Math.min(1.35, 3 / siblings.length)
      : (i + 0.1) * Math.PI * 2 / roots.length
    const length = parent ? 98 : roots.length > 1 ? 120 : 0
    const direction = parent && roots.length === 1 && node.type === 'Effort'
      ? (i + 0.18) * Math.PI * 2 / siblings.length : angle
    points.set(node.id, {
      x: (parent ? parent.x : 0) + Math.cos(direction) * length,
      y: (parent ? parent.y : 0) + Math.sin(direction) * length,
      angle: direction,
    })
  }

  const bodies = nodes.map(n => ({
    ...n, point: points.get(n.id)!, anchor: n.parent ? points.get(n.parent) : undefined,
    dx: 0, dy: 0,
  }))
  const aspect = Math.max(0.7, Math.min(2, width / height))
  for (let step = 0; step < 180; step++) {
    for (const a of bodies) {
      const p = a.point
      a.dx = -p.x * 0.022 / aspect
      a.dy = -p.y * 0.022 * aspect
      for (const b of bodies) {
        if (a === b) continue
        const dx = p.x - b.point.x, dy = p.y - b.point.y
        const distance = Math.max(0.01, Math.hypot(dx, dy))
        const linked = a.anchor === b.point || b.anchor === p
        const spring = linked ? (distance - 45 - radii[a.type] - radii[b.type]) * 0.27 : 0
        const force = (48000 / (distance * distance) - spring) / distance
        a.dx += dx * force
        a.dy += dy * force
      }
    }
    for (const b of bodies) {
      const speed = Math.min(0.46, 9 / Math.hypot(b.dx, b.dy)) * (1 - step / 180)
      b.point.x += b.dx * speed
      b.point.y += b.dy * speed
    }
  }

  if (height > width) for (const {point} of bodies) {
    const {x, y} = point
    point.x = -y
    point.y = x
  }
  const xs = bodies.map(b => b.point.x), ys = bodies.map(b => b.point.y)
  const left = Math.min(...xs), bottom = Math.min(...ys)
  const w = Math.max(...xs) - left, h = Math.max(...ys) - bottom
  const scale = Math.max(0.1, Math.min(1.6, (width - 80) / w, (height - 94) / h))
  const targets = bodies.map(({id, point}) => ({
    id, x: (point.x - left - w / 2) * scale, y: (point.y - bottom - h / 2) * scale,
  }))

  // Reserve labels for hubs where they fit without obscuring another node.
  const labels: {x:number; y:number; w:number; h:number}[] = []
  return targets.map((p,i) => {
    const {type,title} = nodes[i]
    if (type !== 'Goal' && type !== 'Effort') return {...p, label: undefined}
    const w = Math.min(width <= 540 ? 58 : 93, title.length * 3.6 + 10)
    const h = type === 'Goal' ? 23 : 14
    const offset = radii[type] + 7
    const label = [[0,-offset-h],[0,offset+h],[offset+w,0],[-offset-w,0]].find(([dx,dy])=>{
      const x=p.x+dx, y=p.y+dy
      if (Math.abs(x)+w > width/2 || Math.abs(y)+h > height/2) return false
      if (targets.some((n,j) => i!==j && Math.abs(n.x-x)<w+radii[nodes[j].type]+4 && Math.abs(n.y-y)<h+radii[nodes[j].type]+4)) return false
      if (labels.some(l=>Math.abs(x-l.x)<w+l.w+3 && Math.abs(y-l.y)<h+l.h+3)) return false
      labels.push({x,y,w,h})
      return true
    })
    return {...p,label}
  })
}
