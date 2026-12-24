import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { assertReferences, replaceUnchanged, run } from '../scripts/clay-data.mjs'

const sample = {
  version: 1, sample: true,
  goals: [{ id: 'goal', title: 'Goal' }],
  efforts: [{ id: 'effort', title: 'Effort', goal: 'goal' }],
  tickets: [{ id: 'ticket', title: 'Ticket', effort: 'effort', status: 'open', next: 'Write tests', doneWhen: 'Green' }],
  sessions: [{ id: 'worker', title: 'Worker', ticket: 'ticket', status: 'idle' }],
  attention: [{ id: 'ask', title: 'Ask', target: 'ticket', kind: 'question', status: 'open' }],
  history: [{ at: '2024-02-29', added: ['goal'] }, { at: '2024-03-01', added: ['effort', 'ticket'] }],
}

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'clay-data-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'state.json')
  copyFileSync(new URL('../herdr/data/state.schema.json', import.meta.url), join(dir, 'state.schema.json'))
  writeFileSync(file, JSON.stringify(sample, null, 2) + '\n')
  return { file, read: () => readFileSync(file, 'utf8'), cli: (...args) => run(args, dir) }
}

test('check validates schema and references without changing state', t => {
  const { cli, read, file } = fixture(t)
  const original = read()
  cli('check')
  assert.equal(read(), original)
  writeFileSync(file, JSON.stringify({ ...sample, version: 2 }))
  assert.throws(() => cli('check'), /version/)
  writeFileSync(file, JSON.stringify({ ...sample, tickets: [] }))
  assert.throws(() => cli('check'), /worker.ticket/)
})

test('update merges only the selected fields and leaves no lock', t => {
  const { cli, read, file } = fixture(t)
  const next = 'Check "$&"\nשוב'
  cli('update', 'ticket', JSON.stringify({ status: 'done', next }))
  const expected = structuredClone(sample)
  Object.assign(expected.tickets[0], { status: 'done', next })
  assert.deepEqual(JSON.parse(read()), expected)
  assert.equal(existsSync(file + '.lock'), false)
  cli('check')
})

test('preserve the one-line Git diff for compact rows and skip unchanged edits', t => {
  const { cli, read, file } = fixture(t)
  const original = read().replace(JSON.stringify(sample.goals, null, 2).replaceAll('\n', '\n  '),
    '[\n    { "id": "goal", "title": "Goal" }\n  ]')
  writeFileSync(file, original)
  cli('update', 'goal', '{"title":"Goal"}')
  assert.equal(read(), original)
  cli('update', 'goal', '{"title":"Goal $&"}')
  assert.equal(read(), original.replace('"Goal"', () => '"Goal $&"'))
})

test('accept allowed attention targets and a leap day, independent of history coverage', t => {
  const { cli, read } = fixture(t)
  for (const target of ['goal', 'effort', 'ticket']) {
    cli('update', 'ask', JSON.stringify({ target, due: '2028-02-29' }))
    assert.deepEqual(JSON.parse(read()).attention[0], { ...sample.attention[0], target, due: '2028-02-29' })
  }
})

test('invalid edits fail without overwriting state', t => {
  const { cli, read } = fixture(t)
  const original = read()
  for (const patch of ['null', '{}', '[]', 'oops', '{"id":"other"}', '{"status":"idle"}',
    '{"effort":"worker"}', '{"extra":1}', '{"title":" "}', '{"__proto__":{}}']) {
    assert.throws(() => cli('update', 'ticket', patch), patch)
  }
  assert.throws(() => cli('update', 'unknown', '{"title":"x"}'), /Unknown ID/)
  assert.throws(() => cli('update', 'ask', '{"due":"2026-02-29"}'), /due date/)
  assert.equal(read(), original)
})

test('reject duplicate IDs, mistyped links, invalid calendar and history entries', () => {
  for (const change of [
    s => { s.attention[0].id = 'goal' },
    s => { s.efforts[0].goal = 'ticket' },
    s => { s.tickets[0].effort = 'missing' },
    s => { s.sessions[0].ticket = 'goal' },
    s => { s.attention[0].target = 'worker' },
    s => { s.history[0].at = '2023-02-29' },
    s => { s.history[1].at = '2024-02-29' },
    s => { s.history.reverse() },
    s => { s.history[1].added.push('goal') },
    s => { s.history[0].added.push('missing') },
  ]) {
    const state = structuredClone(sample)
    change(state)
    assert.throws(() => assertReferences(state), change.toString())
  }
})

test('reject stale edits and respect another writer’s lock', t => {
  const { cli, file, read } = fixture(t)
  const previous = read()
  const edited = previous + '\n'
  writeFileSync(file, edited)
  assert.throws(() => replaceUnchanged(file, previous, 'stale'), /changed during update/)
  assert.equal(existsSync(file + '.lock'), false)
  writeFileSync(file + '.lock', 'other writer')
  assert.throws(() => cli('update', 'goal', '{"title":"New"}'), { code: 'EEXIST' })
  assert.equal(readFileSync(file + '.lock', 'utf8'), 'other writer')
  assert.equal(read(), edited)
})

test('validate ordered ticket phases and keep the next phase available until done', t => {
  const { cli, read } = fixture(t)
  const patch = changes => cli('update', 'ticket', JSON.stringify(changes))
  assert.throws(() => patch({ completedPhases: 0 }), /requires phases/)
  assert.throws(() => patch({ phases: [] }), /phases/)
  assert.throws(() => patch({ phases: [' '] }), /phases/)
  patch({ phases: ['Plan', 'Build', 'Review'], completedPhases: 2, status: 'active' })
  const previous = read()
  for (const count of [-1, 1.5, 3, 4]) {
    assert.throws(() => patch({ completedPhases: count }), /completedPhases/)
  }
  assert.throws(() => patch({ phases: ['Plan', 'Build'] }), /completedPhases/)
  assert.equal(read(), previous)
  patch({ status: 'done' })
  patch({ completedPhases: 3 })
  assert.throws(() => patch({ status: 'blocked' }), /completedPhases/)
  assert.throws(() => patch({ completedPhases: 4 }), /completedPhases/)
  cli('check')
})
