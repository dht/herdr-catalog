import { test } from 'node:test'
import assert from 'node:assert/strict'
import { destinations, link, removeStep, restore, routeRequest, sample } from '../src/studioModel.ts'

test('branches, feedback loops and removal preserve graph integrity',()=>{
  const graph=link(sample,'revise','qa')
  assert.equal(link(graph,'revise','qa'),graph)
  assert.equal(link(graph,'qa','qa'),graph)
  assert.equal(link(graph,'qa','missing'),graph)
  assert.equal(destinations(graph,'revise')[0].step.title,'QA engineer')
  const next=removeStep(graph,'qa')
  assert.deepEqual(destinations(next,'lead').map(d=>d.step.id),['risk'])
  assert.ok(next.edges.every(e=>e.source!=='qa' && e.target!=='qa'))
  assert.equal(sample.edges.length,6)
})

test('recover multiple drafts and active selection without loading corrupt links',()=>{
  const value={active:'two',graphs:[sample,{id:'two',name:'Review',nodes:[],edges:[]}]}
  assert.deepEqual(restore(JSON.stringify(value)),value)
  assert.throws(()=>restore(JSON.stringify({...value,active:'missing'})))
  assert.throws(()=>restore(JSON.stringify({...value,graphs:[{...sample,nodes:[]},value.graphs[1]]})))
  assert.throws(()=>restore('not json'))
})

test('suggestion inputs contain just the current brief and direct destinations',()=>{
  assert.deepEqual(routeRequest(sample,sample.nodes[0]),{
    current:'Agent · Coordinator · Define a safe release and delegate the checks.',
    options:[{id:'qa',label:'Test · Agent · QA engineer'},{id:'risk',label:'Review · Agent · Risk reviewer'}]
  })
})
