import { Vector3 } from 'three'
import type { Item } from './graphData'

export const dt = 1 / 90
export type Forces = { spread: number; tension: number }
export const defaults: Forces = { spread: 1, tension: 1 }

// Deterministic directions let Replay show the same experiment at any refresh rate.
function direction(i: number) {
  return new Vector3().setFromSphericalCoords(1, Math.acos(Math.sin(i * 1.713) * 0.91), i * 2.39996)
}

export function simulation(nodes: Item[]) {
  const bodies = nodes.map((node,i) => ({
    node, p: direction(i).multiplyScalar(1.1 + (i%3)*0.45),
    v: new Vector3(), a: new Vector3(),
  }))
  const byId = new Map(bodies.map(body => [body.node.id, body]))
  const links = bodies.flatMap(child => {
    const parent = byId.get(child.node.parent ?? '')
    return parent ? [{parent, child}] : []
  })
  const delta = new Vector3()
  let ticks = 0
  let kick = 0

  // Symmetric softened inverse-square repulsion, Hooke springs and a weak
  // central field. Semi-implicit Euler with drag makes the layout come to rest.
  function advance({spread, tension}: Forces) {
    if (ticks >= 810) return false
    for (const b of bodies) b.a.copy(b.p).multiplyScalar(-0.46)
    for (let i=0; i<bodies.length; i++) {
      const b = bodies[i]
      for (let j=0; j<i; j++) {
        const other = bodies[j]
        delta.subVectors(b.p, other.p)
        const strength = 3.4 * spread / Math.pow(delta.lengthSq() + 0.09, 1.5)
        b.a.addScaledVector(delta, strength)
        other.a.addScaledVector(delta, -strength)
      }
    }
    for (const {parent,child} of links) {
      delta.subVectors(parent.p, child.p)
      const spring = 12 * tension * (1 - 1.45 / Math.max(0.01, delta.length()))
      child.a.addScaledVector(delta, spring)
      parent.a.addScaledVector(delta, -spring)
    }
    const drag = Math.exp(-dt * (1.85 + 12 * (ticks/810)**4))
    const cooling = Math.min(1, (810-ticks)/135)
    for (const b of bodies) {
      b.v.addScaledVector(b.a, dt).multiplyScalar(drag).clampLength(0, 7)
      b.p.addScaledVector(b.v, dt*cooling)
    }
    ticks++
    if (ticks===810) for (const b of bodies) b.v.set(0,0,0)
    return ticks<810
  }

  function reheat() {
    kick += 23
    bodies.forEach((b,i) => b.v.copy(direction(kick+i)).multiplyScalar(6))
    ticks=0
  }
  return { bodies, links, advance, reheat, wake(){ticks=0} }
}
