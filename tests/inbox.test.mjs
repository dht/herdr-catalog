import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { createInbox } from '../scripts/inbox.mjs'

const script = fileURLToPath(new URL('../scripts/inbox.mjs', import.meta.url))
const wrapper = fileURLToPath(new URL('../herdr/data/inbox/cli.mjs', import.meta.url))
const approval = { asker: 'reviewer', title: 'Publish the report?', context: 'The draft is complete.', kind: 'approval' }

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'clay-inbox-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const records = join(root, 'records')
  const box = createInbox(records)
  function cli(args, input, entry = script) {
    return new Promise((accept, reject) => {
      const child = spawn(process.execPath, [entry, ...args], {
        cwd: root, env: { CLAY_INBOX_DIR: records }, stdio: 'pipe', timeout: 10000,
      })
      let out = '', err = ''
      child.stdout.on('data', chunk => { out += chunk })
      child.stderr.on('data', chunk => { err += chunk })
      child.once('error', reject)
      child.once('close', code => {
        try { accept({ code, value: code === 0 ? JSON.parse(out) : undefined, err }) }
        catch (error) { reject(error) }
      })
      child.stdin.end(input === undefined ? undefined : JSON.stringify(input))
    })
  }
  return { box, cli, root, records }
}

test('empty startup is read-only and unpublished records stay invisible', t => {
  const { records, box } = setup(t)
  assert.deepEqual(box.list(), [])
  assert.equal(existsSync(records), false)
  mkdirSync(join(records, crypto.randomUUID()), { recursive: true })
  assert.deepEqual(box.list(), [])
  assert.throws(() => box.get('../state.json'), { status: 400 })
  assert.throws(() => box.get(crypto.randomUUID()), { status: 404 })
})

test('validated decisions stay bound to their requester and are acknowledged once', async t => {
  const { box } = setup(t)
  for (const patch of [
    { title: ' ' }, { asker: '' }, { context: 'x'.repeat(4001) }, { extra: 1 },
    { options: ['a', 'b'] }, { kind: 'choice' }, { kind: 'choice', options: ['a', 'a'] },
    { evidence: { chart: [{ label: 'Net', value: Infinity }] } },
    { evidence: { metrics: [{ label: 'Cost', value: 3 }] } },
  ]) assert.throws(() => box.ask({ ...approval, ...patch }), { status: 400 })
  const item = box.ask({ ...approval, ticket: 'review',
    evidence: { chart: [{ label: 'Delta', value: -1 }], metrics: [{ label: 'Rate', value: '90%' }] } })
  assert.equal(item.status, 'pending')
  assert.deepEqual(box.list(), [item])
  assert.throws(() => box.ack(item.id, item.asker), { status: 409 })
  assert.throws(() => box.resolve(item.id, 'yes'), { status: 400 })
  const resolved = box.resolve(item.id, 'reject')
  assert.equal(resolved.status, 'resolved')
  assert.deepEqual(box.list(), [])
  assert.deepEqual(box.list({ all: true }), [resolved])
  assert.throws(() => box.get(item.id, 'another'), { status: 403 })
  await assert.rejects(box.wait(item.id, 'another'), { status: 403 })
  assert.throws(() => box.ack(item.id, 'another'), { status: 403 })
  assert.equal(box.ack(item.id, item.asker).status, 'acknowledged')
  assert.throws(() => box.ack(item.id, item.asker), { status: 409 })
  assert.throws(() => box.resolve(item.id, 'approve'), { status: 409 })
  assert.equal(box.get(item.id).answer, 'reject')
})

test('two independent CLIs wait, claim and resume only their own branches', async t => {
  const { cli, box, root } = setup(t)
  const source = join(root, 'draft.json')
  writeFileSync(source, JSON.stringify({ ...approval, kind: 'choice', options: ['Brief', 'Detailed'], asker: 'writer' }))
  const [{ value: a }, { value: b }] = await Promise.all([
    cli(['ask'], approval), cli(['ask', '--file', source]),
  ])
  assert.notEqual(a.id, b.id)
  assert.deepEqual((await cli(['list', '--asker', 'writer'], undefined, wrapper)).value, [b])
  assert.deepEqual(box.list().map(q => q.createdAt), [a.createdAt, b.createdAt].sort())
  assert.equal((await cli(['wait', a.id, '--asker', b.asker])).code, 1)
  assert.equal((await cli(['wait', a.id, '--asker', a.asker, '--timeout-ms', '20'])).code, 2)
  assert.equal((await cli(['resolve', b.id, '--answer', 'wrong'])).code, 1)
  const resumed = []
  async function resume({ id, asker }) {
    const reply = await cli(['wait', id, '--asker', asker, '--timeout-ms', '5000'])
    assert.equal(reply.code, 0, reply.err)
    assert.equal(reply.value.id, id)
    assert.equal(reply.value.asker, asker)
    const claimed = await cli(['ack', id, '--asker', asker])
    assert.equal(claimed.code, 0, claimed.err)
    resumed.push([asker, claimed.value.answer])
  }
  const first = resume(a)
  const second = resume(b)
  assert.equal((await cli(['resolve', b.id, '--answer', 'Brief'], undefined, wrapper)).code, 0)
  await second
  assert.deepEqual(resumed, [['writer', 'Brief']])
  assert.equal(box.get(a.id).status, 'pending')
  assert.equal((await cli(['resolve', a.id], { answer: 'reject' })).code, 0)
  await first
  assert.deepEqual(resumed, [['writer', 'Brief'], ['reviewer', 'reject']])
  const recovered = await cli(['list', '--all', '--asker', a.asker])
  assert.equal(recovered.value[0].status, 'acknowledged')
})

test('competing resolves and acknowledgements each have one winner', async t => {
  const { box, cli } = setup(t)
  const item = box.ask(approval)
  const replies = await Promise.all(['approve', 'reject'].map(answer => cli(['resolve', item.id], { answer })))
  assert.deepEqual(replies.map(r => r.code).sort(), [0, 1])
  const winner = replies.find(r => r.code === 0).value.answer
  const claims = await Promise.all([1, 2].map(() => cli(['ack', item.id, '--asker', item.asker])))
  assert.deepEqual(claims.map(r => r.code).sort(), [0, 1])
  assert.equal(box.get(item.id).answer, winner)
})

test('free text stays inert, including flags, newlines and shell syntax', async t => {
  const { box, cli, root } = setup(t)
  const { id } = box.ask({ ...approval, kind: 'text' })
  assert.throws(() => box.resolve(id, ' '), { status: 400 })
  const answer = '--help\n$(touch unexpected) "yes"'
  assert.equal((await cli(['resolve', id, '--answer', answer])).value.answer, answer)
  assert.equal(box.get(id).answer, answer)
  assert.equal(existsSync(join(root, 'unexpected')), false)
})

test('native count and zero-based option selection require no user-supplied answer in argv', async t => {
  const { box, cli } = setup(t)
  const { id } = box.ask({ ...approval, kind: 'choice', options: ['Alpha', '--Beta'] })
  assert.equal((await cli(['count'], undefined, wrapper)).value, 1)
  assert.equal((await cli(['resolve', id, '--option-index', '2'])).code, 1)
  const selected = await cli(['resolve', id, '--option-index', '1'], undefined, wrapper)
  assert.equal(selected.value.answer, '--Beta')
  assert.equal((await cli(['count'], undefined, wrapper)).value, 0)
})

test('a text suggestion is optional, bounded and cannot pre-authorize any decision', t => {
  const {box} = setup(t)
  const text = {...approval, kind:'text'}
  for (const invalid of [
    {...approval, suggestion:'approve'}, {...approval, kind:'choice', options:['a','b'], suggestion:'a'},
    ...['', '  ', '🌳'.repeat(4001), 42, null, {answer:'approve'}].map(suggestion=>({...text,suggestion}))
  ]) assert.throws(()=>box.ask(invalid), {status:400})
  const suggestion='🌳'.repeat(4000)
  const row=box.ask({...text, suggestion})
  assert.equal(box.get(row.id).suggestion, suggestion)
  assert.equal(box.get(row.id).answer, undefined)
  assert.equal(box.get(row.id).status, 'pending')
  assert.equal(box.ask(text).suggestion,undefined)
  assert.equal(box.resolve(row.id,'Different reply').answer,'Different reply')
})
