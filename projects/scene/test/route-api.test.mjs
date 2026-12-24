import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { routeApi, routeKey, routePlugin } from '../server/routes.mjs'
import { request } from './local-request.mjs'

const options = [{ id: 'private-a', label: 'Writer' }, { id: 'private-b', label: 'Reviewer' }]
const body = { current: 'Check the accuracy of a document', options }
const ask = (handle, input = {}) => request(handle, {
  url: '/api/flow/route', body, headers: { 'x-clay-route': '1' }, ...input,
})
const response = (answer, status = 'completed') => Response.json({
  status, output: [{ type: 'reasoning' }, { type: 'message', content: [
    { type: 'output_text', text: JSON.stringify(answer) },
  ] }],
})

test('route settings only read a private root .env, prefer process settings and leave them unchanged', t => {
  const dir = mkdtempSync(join(tmpdir(), 'flow-config-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, '.env')
  const env = {}
  assert.equal(routeKey(dir, env), undefined)
  writeFileSync(file, 'OTHER=ignored\nOPENAI_API_KEY="local-test"\n', { mode: 0o600 })
  assert.equal(routeKey(dir, env), 'local-test')
  assert.deepEqual(env, {})
  assert.equal(routeKey(dir, { OPENAI_API_KEY: 'explicit' }), 'explicit')
  if (process.getuid) {
    chmodSync(file, 0o644)
    assert.equal(routeKey(dir, env), undefined)
    rmSync(file)
    writeFileSync(join(dir, 'alternate'), 'OPENAI_API_KEY=ignored', { mode: 0o600 })
    symlinkSync(join(dir, 'alternate'), file)
    assert.equal(routeKey(dir, env), undefined)
  }
})

test('missing key, cross-origin requests, invalid inputs and suspected credentials never trigger a call', async () => {
  let calls = 0
  const send = () => { calls++ }
  const handle = routeApi({ apiKey: 'unit-test', send })
  assert.equal((await ask(routeApi({ send }))).code, 503)
  for (const overrides of [{ ip: '192.168.0.1' }, { headers: {} },
    { headers: { 'x-clay-route': '1', origin: 'http://unrelated.test' } }])
    assert.equal((await ask(handle, overrides)).code, 403)
  assert.equal((await ask(handle, { method: 'GET' })).code, 405)
  for (const invalid of [{ ...body, key: 'client' }, { ...body, current: '  ' },
    { ...body, current: 'X'.repeat(2001) }, { ...body, current: 'token=placeholder' },
    { ...body, options: [] }, { ...body, options: [...options, options[0]] },
    { ...body, options: [{ ...options[0], other: 'hidden' }] }])
    assert.equal((await ask(handle, { body: invalid })).code, 400)
  assert.equal((await ask(handle, { body:'a'.repeat(25000) })).code, 413)
  assert.equal(calls, 0)
})

test('only labels go to Responses, strict choices map back to the original handoff or human review', async () => {
  for (const [route, target] of [['option_1', 'private-b'], ['human', null]]) {
    let recorded
    const handle = routeApi({ apiKey: 'unit-test', send: async (url, init) => {
      recorded = { url, init }
      return response({ route, reason: 'Check before publishing.' })
    } })
    assert.deepEqual(await ask(handle), { code: 200, target, reason: 'Check before publishing.' })
    assert.equal(recorded.url, 'https://api.openai.com/v1/responses')
    const { init } = recorded
    assert.equal(init.redirect, 'error')
    assert.equal(init.headers.Authorization, 'Bearer unit-test')
    assert.doesNotMatch(init.body, /private-a|private-b|unit-test/)
    const payload = JSON.parse(init.body)
    assert.equal(payload.store, false)
    assert.equal(payload.tools, undefined)
    assert.equal(payload.text.format.strict, true)
    assert.deepEqual(payload.text.format.schema.properties.route.enum, ['human', 'option_0', 'option_1'])
    assert.deepEqual(JSON.parse(payload.input).choices.map(option=>option.label), ['Writer', 'Reviewer'])
  }
})

test('incomplete, refused, invalid and failed responses never disclose internals or route work', async () => {
  const answer = { route: 'option_1', reason: 'internal' }
  for (const send of [() => response(answer, 'incomplete'), () => response({ ...answer, route: 'private-b' }),
    () => response({ ...answer, command: 'blocked' }), () => response({ ...answer, reason: ' ' }),
    () => Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal' }] }] }),
    () => new Response('internal', { status: 429 }), () => { throw Error('internal') }]) {
    const reply = await ask(routeApi({ apiKey: 'unit-test', send }))
    assert.equal(reply.code, 502)
    assert.equal(reply.target, undefined)
    assert.doesNotMatch(reply.error, /internal|unit-test/)
  }
})

test('no concurrent calls or automatic retries', async () => {
  const started = Promise.withResolvers()
  const pending = Promise.withResolvers()
  let calls = 0
  const handle = routeApi({ apiKey: 'unit-test', send: () => { calls++; started.resolve(); return pending.promise } })
  const first = ask(handle)
  await started.promise
  assert.equal((await ask(handle)).code, 409)
  pending.reject(Error())
  assert.equal((await first).code, 502)
  assert.equal(calls, 1)
})

test('plugin only attaches to local dev and forwards unrelated requests', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'flow-plugin-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const plugin = routePlugin(dir)
  assert.equal(plugin.apply, 'serve')
  const installed = []
  const mount = (host, port, httpServer = {}) => plugin.configureServer({
    config: { server: { host, port } }, httpServer,
    middlewares: { use(handle) { installed.push(handle) } },
  })
  mount('0.0.0.0', 5173)
  mount('127.0.0.1', 5174)
  mount('localhost', 5173, null)
  assert.equal(installed.length, 0)
  mount('localhost', 5173)
  assert.equal(installed.length, 1)
  assert.equal(await installed[0]({url:'/api/inbox'}, {}, () => 'next'), 'next')
})
