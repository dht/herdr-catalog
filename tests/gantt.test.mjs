import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readState } from '../shared/mods/clay-board/board.js'
import { dateLabel, schedule } from '../shared/mods/clay-board/schedule.js'

const ticket = { id:'draft', effort:'writing', status:'blocked', title:'Draft',
  next:'Ask reviewer', doneWhen:'Reviewed', phases:['Draft','Review','Publish'], completedPhases:1 }
const state = {version:1, sample:true, goals:[{id:'launch',title:'Publish', emoji:'📝',codename:'Editorial',kind:'finite'}],
  efforts:[{id:'writing',goal:'launch',title:'Copy'}], attention:[], sessions:[],
  tickets:[ticket, {...ticket,id:'map',status:'done'}, {...ticket,id:'later',status:'open',completedPhases:0}],
  history:[{at:'2024-02-28',added:['map']},{at:'2024-02-29',added:['draft']}]}

test('schedule aggregates dates across leap day, uses recorded phases and leaves undated work unscheduled', () => {
  const result = schedule(state)
  const project = result.projects[0]
  const [draft,map,later] = project.efforts[0].tickets
  assert.equal(result.count,4)
  assert.equal(dateLabel(project.start),'Feb 28')
  assert.equal(dateLabel(project.end-1),'Mar 2')
  assert.deepEqual(draft.phases.map(p=>[p.name,p.status,dateLabel(p.at)]),[
    ['Draft','done','Feb 29'], ['Review','blocked','Mar 1'], ['Publish','open','Mar 2']])
  assert.equal(map.done,3)
  assert.ok(map.phases.every(p=>p.status==='done'))
  assert.ok(Number.isNaN(later.start))
})
test('filtering keeps parent context and reflows aggregate spans without inferring undated phases', () => {
  const blocked=schedule(state,'blocked')
  assert.equal(blocked.count,3)
  assert.deepEqual(blocked.projects[0].efforts[0].tickets.map(t=>t.id),['draft'])
  assert.equal(schedule(state,'remaining').projects[0].efforts[0].tickets.length,2)
  assert.equal(schedule({...state,tickets:[]},'blocked').projects.length,0)
  assert.equal(schedule({...state,history:[]}).columns.length,0)
  assert.equal(schedule({...state,tickets:[{...ticket,phases:undefined}]}).count,0)
})
test('long timelines stay bounded and project kind is validated independently from ticket status', () => {
  assert.equal(readState(JSON.stringify(state)).goals[0].kind,'finite')
  assert.throws(()=>readState(JSON.stringify({...state, goals:[{...state.goals[0], kind:'active'}]})))
  const long=schedule({...state,history:[state.history[0],{at:'2033-03-01',added:['draft']}]})
  assert.ok(long.stride > 1 && long.columns.length <= 84)
})
