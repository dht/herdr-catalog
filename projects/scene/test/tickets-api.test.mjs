import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { ticketApi } from '../server/tickets.mjs'
import { request } from './local-request.mjs'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'clay-api-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const folder = join(root, 'herdr/data')
  await mkdir(folder, { recursive: true })
  const file = join(folder, 'state.json')
  const handle = ticketApi(root)
  const get = (path, options) => request(handle, { url: '/api/clay/' + path, ...options })
  const state = {
    goals: [{ id: 'one', title: 'First', codename: 'Galaxy' }, { id: 'two', title: 'Second' }],
    efforts: [{ id: 'blue', goal: 'one' }, { id: 'green', goal: 'two' }],
    tickets: [
      { id: 'a', effort: 'blue', status: 'active', phases: ['Test'], completedPhases: 0, label: 'private' },
      { id: 'b', effort: 'green', status: 'blocked' },
      { id: 'c', effort: 'blue', status: 'blocked' },
    ],
    sessions: [{ title: 'private' }],
  }
  await writeFile(file, JSON.stringify(state))
  return { get, state, file }
}

test('project, effort and ticket views share filters and load the latest Git records', async t => {
  const { get, state, file } = await fixture(t)
  assert.deepEqual((await get('projects')).projects, state.goals)
  assert.deepEqual((await get('efforts?project=two')).efforts, [state.efforts[1]])
  assert.equal((await get('tickets')).tickets.length, 3)
  assert.equal((await get('tickets?effort=blue')).tickets.length, 2)
  assert.equal((await get('tickets?status=blocked')).tickets.length, 2)
  assert.deepEqual((await get('tickets?effort=blue&status=blocked')).tickets, [state.tickets[2]])
  const detail = await get('tickets/a')
  assert.deepEqual(detail.project, state.goals[0])
  assert.deepEqual(detail.effort, state.efforts[0])
  assert.equal(detail.ticket.completedPhases, 0)
  assert.doesNotMatch(JSON.stringify(detail), /private/)
  state.tickets[0].status = 'done'
  await writeFile(file, JSON.stringify(state))
  assert.equal((await get('tickets/a')).ticket.status, 'done')
  await writeFile(file, '{')
  assert.equal((await get('tickets')).code, 503)
})

test('local GET only, reject unknown resources and invalid filters', async t => {
  const { get } = await fixture(t)
  for (const options of [{ ip: '192.168.1.2' }, { headers: { origin: 'https://example.com' } },
    { headers: { 'x-clay-read': undefined } }, { headers: { host: 'other.test:5173' } }])
    assert.equal((await get('tickets', options)).code, 403)
  assert.equal((await get('tickets', { method: 'POST' })).code, 405)
  for (const path of ['tickets/unknown', 'tickets/a/extra', 'sessions', 'workspace.local.json', 'tickets/%2F'])
    assert.equal((await get(path)).code, 404)
  for (const path of ['tickets?status=bad', 'tickets?status=open&status=done', 'tickets/a?status=open',
    'projects?token=1', 'tickets?effort=...', 'efforts?project='])
    assert.equal((await get(path)).code, 400)
})
