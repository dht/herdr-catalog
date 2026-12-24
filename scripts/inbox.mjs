import { randomUUID } from 'node:crypto'
import { linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import Ajv from 'ajv'
import schema from '../herdr/data/inbox/request.schema.json' with { type: 'json' }

// Skip schema compilation for the sidebar's metadata-only count.
const ajv = new Ajv({ ownProperties: true })
const responseSchema = { definitions: schema.definitions, $ref: '#/definitions/response' }
const requestValid = data => ajv.validate(schema, data)
const responseValid = data => ajv.validate(responseSchema, data)
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const now = () => new Date().toISOString()
function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}

function checkAnswer({ kind, options }, response) {
  if (!responseValid(response)) fail(400, 'Expected a nonempty answer of at most 4000 characters.')
  if (kind === 'choice' && !options.includes(response.answer)) fail(400, 'Select one of the supplied options.')
  if (kind === 'approval' && !['approve', 'reject'].includes(response.answer)) fail(400, 'Choose approve or reject.')
}

// Never expose a partially written JSON file. Hard linking on the same local
// filesystem is atomic and fails if another process already published this step.
function publish(dir, name, value) {
  const tmp = join(dir, '.' + randomUUID())
  try {
    writeFileSync(tmp, JSON.stringify(value) + '\n', { flag: 'wx', mode: 0o600, flush: true })
    linkSync(tmp, join(dir, name))
  } catch (error) {
    if (error.code === 'EEXIST') fail(409, 'That step is already recorded. Read the latest request.')
    throw error
  } finally {
    try { unlinkSync(tmp) } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
}

function read(dir, name) {
  const path = join(dir, name)
  const info = lstatSync(path, { throwIfNoEntry: false })
  if (!info) return
  if (!info.isFile() || info.size > 131072) fail(500, 'Invalid inbox file.')
  try { return JSON.parse(readFileSync(path, 'utf8')) }
  catch { fail(500, 'Unreadable inbox record.') }
}

function match(item, asker) {
  if (item.asker !== asker) fail(403, 'The requester does not match.')
}

export function createInbox(records) {
  function dir(id) {
    if (typeof id !== 'string' || !uuid.test(id)) fail(400, 'Expected a request UUID.')
    return join(records, id)
  }

  function ask(request) {
    if (!requestValid(request)) fail(400, ajv.errorsText(ajv.errors))
    const id = randomUUID()
    mkdirSync(records, { recursive: true, mode: 0o700 })
    if (!lstatSync(records).isDirectory()) fail(500, 'Invalid inbox directory.')
    mkdirSync(dir(id), { mode: 0o700 })
    publish(dir(id), 'request.json', { id, createdAt: now(), request })
    return get(id)
  }

  function get(id, asker) {
    const path = dir(id)
    if (!lstatSync(path, { throwIfNoEntry: false })?.isDirectory()) fail(404, 'Unknown request.')
    const item = read(path, 'request.json')
    if (!item) fail(404, 'Unknown request.')
    if (item.id !== id || !requestValid(item.request) || !Number.isFinite(Date.parse(item.createdAt)))
      fail(500, 'Invalid inbox request.')
    const value = { ...item.request, id, createdAt: item.createdAt, status: 'pending' }
    if (asker !== undefined) match(value, asker)
    const decision = read(path, 'decision.json')
    if (decision === undefined) return value
    if (decision?.id !== id || decision.asker !== value.asker || !Number.isFinite(Date.parse(decision.resolvedAt)))
      fail(500, 'Mismatched decision.')
    checkAnswer(value, { answer: decision.answer })
    Object.assign(value, { answer: decision.answer, resolvedAt: decision.resolvedAt, status: 'resolved' })
    const ack = read(path, 'ack.json')
    if (ack === undefined) return value
    if (ack?.id !== id || ack.asker !== value.asker || !Number.isFinite(Date.parse(ack.acknowledgedAt)))
      fail(500, 'Mismatched acknowledgement.')
    return { ...value, status: 'acknowledged', acknowledgedAt: ack.acknowledgedAt }
  }

  function published() {
    const folder = lstatSync(records, { throwIfNoEntry: false })
    if (!folder) return []
    if (!folder.isDirectory()) fail(500, 'Invalid inbox directory.')
    const result = []
    for (const entry of readdirSync(records, { withFileTypes: true })) {
      if (!entry.isDirectory() || !uuid.test(entry.name)) continue
      // The directory may exist just before the initial request is published.
      if (!lstatSync(join(records, entry.name, 'request.json'), { throwIfNoEntry: false })) continue
      result.push(entry.name)
    }
    return result
  }

  function count() {
    return published().filter(id => !lstatSync(join(dir(id), 'decision.json'), { throwIfNoEntry: false })).length
  }

  function list({ all = false, asker } = {}) {
    const result = published().map(id => get(id)).filter(item =>
      (all || item.status === 'pending') && (asker === undefined || item.asker === asker))
    return result.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  }

  function decide(id, answer) {
    const item = get(id)
    if (item.status !== 'pending') fail(409, 'This request already has an answer.')
    checkAnswer(item, { answer })
    publish(dir(id), 'decision.json', { id, asker: item.asker, answer, resolvedAt: now() })
    return get(id)
  }

  function ack(id, asker) {
    const item = get(id)
    match(item, asker)
    if (item.status !== 'resolved') fail(409, 'Only an unacknowledged answer can be claimed.')
    publish(dir(id), 'ack.json', { id, asker, acknowledgedAt: now() })
    return get(id)
  }

  async function wait(id, asker, timeoutMs = 60000) {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > 86400000)
      fail(400, 'Timeout must be between 0 and 86400000 milliseconds.')
    const end = performance.now() + timeoutMs
    for (;;) {
      const item = get(id)
      match(item, asker)
      if (item.status !== 'pending') return item
      const left = end - performance.now()
      if (left <= 0) fail(408, 'Still pending. Wait again with the same request ID and requester.')
      await sleep(Math.min(left, 350))
    }
  }

  return { ask, count, list, get, resolve: decide, ack, wait }
}

const usage = 'Usage: inbox ask [--file path] | count | list [--all] [--asker agent] | get <id> [--asker agent] | resolve <id> [--file path | --answer value | --option-index n] | wait <id> --asker agent [--timeout-ms n] | ack <id> --asker agent'
function input(file) {
  if (!file && process.stdin.isTTY) fail(400, 'Pipe JSON through stdin or provide --file.')
  const text = readFileSync(file || 0, 'utf8')
  if (text.length > 131072) fail(400, 'Input too long.')
  try { return JSON.parse(text) }
  catch { fail(400, 'Expected JSON input.') }
}

async function run([command, ...args]) {
  const commands = new Map([
    ['ask', ['file']], ['count', []], ['list', ['all', 'asker']], ['get', ['asker']],
    ['resolve', ['answer', 'file', 'option-index']], ['wait', ['asker', 'timeout-ms']], ['ack', ['asker']],
  ])
  if (!commands.has(command)) fail(400, usage)
  const options = Object.fromEntries(commands.get(command).map(key => [key, { type: key === 'all' ? 'boolean' : 'string' }]))
  // Accept --answer as a literal argument even if its value starts with "--".
  if (command === 'resolve' && args.length === 3 && args[1] === '--answer') args.splice(1, 2, '--answer=' + args[2])
  const { positionals, values } = parseArgs({ args, options, allowPositionals: true })
  if (positionals.length !== (['ask', 'list', 'count'].includes(command) ? 0 : 1)) fail(400, usage)
  const [id] = positionals
  const box = createInbox(process.env.CLAY_INBOX_DIR || fileURLToPath(new URL('../herdr/data/inbox/records/', import.meta.url)))
  switch (command) {
    case 'ask': return box.ask(input(values.file))
    case 'count': return box.count()
    case 'list': return box.list(values)
    case 'get': return box.get(id, values.asker)
    case 'resolve': {
      if (Object.keys(values).length > 1) fail(400, usage)
      const index = values['option-index']
      if (index !== undefined) {
        const item = box.get(id)
        if (item.kind !== 'choice' || !/^[0-7]$/.test(index) || Number(index) >= item.options.length)
          fail(400, 'Invalid choice index.')
        return box.resolve(id, item.options[Number(index)])
      }
      const result = values.answer !== undefined ? { answer: values.answer } : input(values.file)
      if (!responseValid(result)) fail(400, 'Expected a JSON object with an answer.')
      return box.resolve(id, result.answer)
    }
    case 'wait': return box.wait(id, values.asker, values['timeout-ms'] === undefined ? undefined : Number(values['timeout-ms']))
    case 'ack': return box.ack(id, values.asker)
  }
}

export async function main() {
  try { console.log(JSON.stringify(await run(process.argv.slice(2)))) }
  catch (error) {
    console.error(error.status ? error.message : 'Inbox command failed. Check arguments and local files.\n' + usage)
    process.exitCode = error.status === 408 ? 2 : 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) void main()
