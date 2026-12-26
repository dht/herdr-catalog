import {test} from 'node:test'
import assert from 'node:assert/strict'
import {assignedBoard,readOverview} from '../src/companyOverview.ts'
import {branch,graphItems,layout} from '../src/graphData.ts'
import {simulation} from '../src/forces.ts'
import {schedule} from '../../../shared/mods/clay-board/schedule.js'

const board={
  goals:[{id:'a',title:'Product'},{id:'b',title:'Research'}],
  efforts:[{id:'milestone',title:'First build',goal:'a'}],
  tickets:[{id:'task',title:'Demo',effort:'milestone',status:'open',phases:['Build'],doneWhen:'Reviewed',next:'Start'}],
  sessions:[{id:'s',title:'Design',ticket:'task'}],
  attention:[{id:'approval',title:'Feedback',target:'task'}],
  history:[{at:'2026-01-01',added:['task']}]
}
const worker={id:'w1',name:'Ada',role:'Reviewer',status:'idle',goal:'a',ticket:'task'}

test('a single read projects the same assignments onto Gantt and both graphs without creating work',async t=>{
  const data={revision:8,board,assignments:[worker,{...worker,id:'w2',name:'Pat',ticket:undefined}]}
  const controller=new AbortController()
  const get=t.mock.method(globalThis,'fetch',async(path,options)=>{
    assert.equal(path,'/api/company/overview')
    assert.deepEqual(options.headers,{'x-clay-company':'1'})
    assert.equal(options.cache,'no-store')
    assert.equal(options.redirect,'error')
    assert.equal(options.signal,controller.signal)
    assert.equal(options.method??'GET','GET')
    return Response.json(data)
  })
  const overview=await readOverview(controller.signal)
  const plan=schedule(assignedBoard(overview))
  assert.equal(plan.projects[0].assignees.length,2)
  const rows=plan.projects[0].efforts[0].tickets
  assert.equal(rows.length,1)
  assert.deepEqual(rows[0].assignees,['Ada · Reviewer · idle'])
  assert.equal(rows[0].status,'open')
  assert.equal(plan.start,schedule(board).start)
  const nodes=graphItems(overview)
  assert.deepEqual(nodes.filter(n=>n.type==='Agent').map(n=>n.parent),['task','a'])
  assert.deepEqual(branch(nodes,'task').map(n=>n.id),['task','s','approval','agent:w1'])
  assert.equal(nodes.filter(n=>n.type==='Session').length,1)
  assert.equal(simulation(nodes).links.length,nodes.length-board.goals.length)
  assert.ok(layout(nodes,1024,600).every(n=>Number.isFinite(n.x+n.y)))
  assert.equal(get.mock.calls.length,1)
  assert.deepEqual(overview.board,board)
})

test('moved tickets, stale workers and duplicate placements cannot create false links',async t=>{
  const assignments=[{...worker,goal:'b'},worker,{...worker,id:'w2',goal:'absent'},null]
  t.mock.method(globalThis,'fetch',async()=>Response.json({revision:9,board,assignments}))
  const overview=await readOverview(new AbortController().signal)
  assert.equal(overview.assignments.length,1)
  assert.equal(assignedBoard(overview).tickets[0].assignees,undefined)
  assert.equal(graphItems(overview).at(-1).parent,'b')
})

test('the overview rejects API failures, HTML fallbacks and invalid board data',async t=>{
  const get=t.mock.method(globalThis,'fetch')
  for(const response of [Response.json({error:'unavailable'},{status:503}),new Response('<html>'),Response.json({revision:1,board:{}})]){
    get.mock.mockImplementation(async()=>response)
    await assert.rejects(()=>readOverview(new AbortController().signal))
  }
})
