import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from "node:fs"
import { byEffort, readState, indexBoard, liveSessions, snapshot } from '../shared/mods/clay-board/board.js'

function state() {
  return { version: 1, sample: true, goals: [{id:'g', title:'Goal'}],
    efforts: [{id:'e', goal:'g', title:'Effort'}],
    tickets: ['done','blocked'].map((status,i) => ({ id:'t'+i, effort:'e', title:'Work', status, doneWhen:'Verified', next:'Review' })),
    sessions: ['one','two'].map(id => ({ id, title:'Agent', ticket:'t1', status:'done' })),
    attention: [{ id:'a', kind:'decision', title:'Approve?', target:'t1', status:'open' },
      { id:'b', kind:'review', title:'Read', target:'e', status:'resolved' }], history: [] }
}

test('progress counts tickets and Attention counts requests regardless of agents', () => {
  const data = state()
  for (const sessions of [data.sessions, []]) {
    const board = indexBoard(readState(JSON.stringify({...data, sessions})))
    assert.deepEqual(board.progress('g'), { done: 1, total: 2, fraction: 0.5 })
    assert.deepEqual(board.queue.map(q => q.id), ['a'])
    assert.deepEqual(board.path(board.queue[0].target), ['g','e','t1'])
    assert.deepEqual(board.path('e'), ['g','e'])
    assert.deepEqual(board.path('g'), ['g'])
  }
})

test('incomplete saves, duplicate records and missing parents are rejected', () => {
  assert.throws(() => readState('{'))
  assert.throws(() => readState(JSON.stringify({ ...state(), tickets: [{}] })))
  assert.throws(() => readState(JSON.stringify({ ...state(), goals: [{id:'e',title:'Goal'}] })))
  assert.throws(() => indexBoard({ ...state(), goals: [] }))
})

test('only explicit live ticket labels link to terminals and snapshots omit personal details', () => {
  const term = { state: 'live', address:'t2', title:'private', labels:{'clay.ticket':'t1'} }
  const agents = [{ address:'t2', status:'blocked', pane:'p', title:'private' }]
  const list = liveSessions([term, {...term, labels:{}}, {...term,state:'finished'}], agents)
  assert.deepEqual(list.map(x=>[x.ticket,x.pane,x.status]), [['t1','p','blocked']])
  assert.deepEqual(snapshot(agents,42), { at:42, counts:{ working:0, blocked:1, idle:0, done:0 } })
})

test('local aliases work without labels, explicit links override them and address duplicates collapse', () => {
  const terms = [
    { state: 'live', address: 'a', labels: { 'clay.ticket': 't1' } },
    { state: 'live', address: 'a' },
    { state: 'live', address: 'b', status: 'working' },
    { state: 'finished', address: 'gone' }
  ]
  const agents = [{ address: 'a', pane: 'pane', app: 'codex', status: 'idle' },
    { address: 'b', program: { name: 'OMP' } }]
  const live = liveSessions(terms, agents, { a: 't0', b: 't0', gone: 't0' })
  assert.deepEqual(live, [
    { address: 'a', pane: 'pane', title: 'codex', status: 'idle', ticket: 't1' },
    { address: 'b', pane: undefined, title: 'OMP', status: 'working', ticket: 't0' }
  ])
  const indexed = byEffort(indexBoard(state()), [...live, { address: 'unknown', ticket: 'outside' }])
  assert.deepEqual([...indexed.keys()], ['e'])
  assert.deepEqual(indexed.get('e'), live)
})

test('the workspace goal resolves its live ticket via the Clay ecosystem effort', () => {
  const board = indexBoard(readState(readFileSync(new URL('../herdr/data/state.json', import.meta.url), 'utf8')))
  const links = liveSessions([{ state: 'live', address: 'local' }], [], { local: 'clay-ui' })
  const groups = byEffort(board, links)
  assert.deepEqual(board.path(links[0].ticket), ['clay', 'clay-ecosystem', 'clay-ui'])
  assert.equal(groups.get('clay-ecosystem').length, 1)
  assert.equal(groups.size, 1)
})
