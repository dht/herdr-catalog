import { closeSync, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import Ajv from 'ajv'

const collections = ['goals', 'efforts', 'tickets', 'sessions', 'attention']
const links = [
  ['efforts', 'goal', ['goals']],
  ['tickets', 'effort', ['efforts']],
  ['sessions', 'ticket', ['tickets']],
  ['attention', 'target', ['goals', 'efforts', 'tickets']],
]

function isDate(value) {
  const date = new Date(value)
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
}

export function assertReferences(state) {
  const ids = new Map()
  for (const type of collections) {
    for (const { id } of state[type]) {
      if (ids.has(id)) throw Error(`Duplicate ID ${id} in ${ids.get(id)} and ${type}`)
      ids.set(id, type)
    }
  }
  for (const [type, field, allowed] of links) {
    for (const row of state[type]) {
      if (!allowed.includes(ids.get(row[field]))) {
        throw Error(`${type}/${row.id}.${field}: ${row[field]} must reference ${allowed.join(' or ')}`)
      }
    }
  }

  for (const { id, phases, completedPhases, status } of state.tickets) {
    if (completedPhases === undefined) continue
    if (!phases) throw Error(`Ticket ${id}: completedPhases requires phases`)
    if (completedPhases > phases.length || (status !== 'done' && completedPhases === phases.length)) {
      throw Error(`Ticket ${id}: completedPhases must leave an unfinished phase until the ticket is done`)
    }
  }

  for (const { id, due } of state.attention) {
    if (due !== undefined && !isDate(due)) throw Error(`Invalid due date ${due} on ${id}`)
  }

  let previous = ''
  const added = new Set()
  for (const { at, added: entries } of state.history) {
    if (!isDate(at)) throw Error(`Invalid history date ${at}`)
    if (at <= previous) throw Error(`History dates must strictly increase at ${at}`)
    previous = at
    for (const id of entries) {
      if (!ids.has(id)) throw Error(`Unknown history ID ${id} on ${at}`)
      if (added.has(id)) throw Error(`Duplicate history ID ${id} on ${at}`)
      added.add(id)
    }
  }
}

// Keep the repository's one-row-per-line format so ordinary edits touch one Git line.
function renderRow(row) {
  const fields = Object.entries(row).map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`)
  return `{ ${fields.join(', ')} }`
}

// The same-directory temporary file doubles as an exclusive lock between CLI writers.
// Check the original bytes again to catch editor saves made during validation.
export function replaceUnchanged(path, original, updated) {
  const lock = path + '.lock'
  const info = lstatSync(path)
  if (!info.isFile()) throw Error('Expected state.json to be a regular file')
  const fd = openSync(lock, 'wx', info.mode & 0o777)
  try {
    try {
      writeFileSync(fd, updated, 'utf8')
    } finally {
      closeSync(fd)
    }
    if (readFileSync(path, 'utf8') !== original) throw Error('state.json changed during update. Retry on the new version.')
    renameSync(lock, path)
  } catch (err) {
    unlinkSync(lock)
    throw err
  }
}

export function run(args, directory = fileURLToPath(new URL('../herdr/data/', import.meta.url))) {
  const [command, id, json] = args
  if (!(command === 'check' && args.length === 1 || command === 'update' && id && args.length === 3)) {
    throw Error('Usage: node scripts/clay-data.mjs check | update <id> <JSON object>')
  }
  const file = join(directory, 'state.json')
  const original = readFileSync(file, 'utf8')
  const state = JSON.parse(original)
  const schema = JSON.parse(readFileSync(join(directory, 'state.schema.json'), 'utf8'))
  const ajv = new Ajv({ allErrors: true, ownProperties: true })
  const validate = ajv.compile(schema)
  function check() {
    if (!validate(state)) throw Error(ajv.errorsText(validate.errors, { separator: '\n' }))
    assertReferences(state)
  }
  check()
  if (command === 'check') return 'Clay state valid'

  const patch = JSON.parse(json)
  if (!patch || typeof patch !== 'object' || Array.isArray(patch) || !Object.keys(patch).length) {
    throw Error('Expected a nonempty JSON object')
  }
  if (Object.hasOwn(patch, 'id')) throw Error('Cannot update id')
  for (const type of collections) {
    const rows = state[type]
    const index = rows.findIndex(row => row.id === id)
    if (index < 0) continue
    const before = rows[index]
    const merged = { ...before, ...patch }
    if (isDeepStrictEqual(merged, before)) return `Unchanged ${id}`
    rows[index] = merged
    check()
    const line = original.replace(renderRow(before), () => renderRow(merged))
    replaceUnchanged(file, original, line !== original ? line : JSON.stringify(state, null, 2) + '\n')
    return `Updated ${id}`
  }
  throw Error(`Unknown ID ${id}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(run(process.argv.slice(2)))
  } catch (err) {
    console.error(err.message)
    process.exitCode = 1
  }
}
