import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { simulation, defaults } from '../src/forces.ts'

const nodes = [{id:'goal'}, {id:'effort',parent:'goal'}, ...Array.from({length:10},(_,i) => ({id:'job'+i,parent:'effort'}))]
const positions = world => world.bodies.map(body=>body.p.toArray())

test('3D simulation spreads, settles, replays deterministically and reheats', () => {
  function settle() {
    const world = simulation(nodes)
    for (let i=0; i<1000 && world.advance(defaults); i++) {}
    assert.equal(world.advance(defaults),false)
    assert.ok(world.bodies.every(b => b.v.length() === 0))
    return world
  }
  const world = settle()
  const result = positions(world)
  assert.deepEqual(result,positions(settle()))
  assert.equal(world.links.length,nodes.length-1)
  for (const dimension of [0,1,2]) {
    const axis = result.map(p=>p[dimension])
    assert.ok(Math.max(...axis)-Math.min(...axis)>0.1)
  }
  world.reheat()
  assert.equal(world.advance(defaults),true)
  assert.notDeepEqual(positions(world), result)
})

test('every slider extreme has a finite equilibrium in the sample workspace',async () => {
  const data = JSON.parse(await readFile(new URL('../../../herdr/data/state.json',import.meta.url),'utf8'))
  const nodes = [...data.goals, ...data.efforts, ...data.tickets, ...data.sessions, ...data.attention]
    .map(n=>({...n,parent:n.goal || n.effort || n.ticket || n.target}))
  for(const spread of [0.35,2]) for(const tension of [0.35,2]) {
    const world=simulation(nodes)
    for(let i=0;i<1000 && world.advance({spread,tension});i++) {}
    assert.ok(positions(world).flat().every(Number.isFinite))
    assert.equal(world.advance({spread,tension}),false)
  }
})
