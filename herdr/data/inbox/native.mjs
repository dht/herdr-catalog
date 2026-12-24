// Herdr exec has no stdin. Stage typed replies only inside an existing private
// request directory. The caller passes an opaque nonce, never the reply, in argv.
import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInbox } from '../../../scripts/inbox.mjs'

const records = process.env.CLAY_INBOX_DIR || fileURLToPath(new URL('./records/', import.meta.url))
const inbox = createInbox(records)
const revision = item => createHash('sha256').update(JSON.stringify(item)).digest('hex')
const isId = value => /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value)

function transient(id, nonce) {
  if (!isId(id) || !isId(nonce)) throw Error()
  const dir = join(records, id)
  const info = lstatSync(dir)
  if (!lstatSync(records).isDirectory() || !info.isDirectory() || info.uid !== process.getuid() ||
      (info.mode & 0o077)) throw Error()
  return join(dir, '.reply-' + nonce)
}

function current(id, expected) {
  const item = inbox.get(id)
  if (item.status !== 'pending' || revision(item) !== expected) throw Error()
  return item
}

function dispatch([command, id, expected, value]) {
  if (command === 'native-list')
    return inbox.list().map(item => ({ ...item, revision: revision(item) }))
  if (command === 'native-stage') {
    if (current(id, expected).kind !== 'text') throw Error()
    const nonce = randomUUID()
    return { nonce, path: transient(id, nonce) }
  }
  if (command !== 'native-resolve' && command !== 'native-clean') throw Error()
  if (isId(value)) {
    const path = transient(id, value)
    try {
      if (command === 'native-clean') return {}
      if (current(id, expected).kind !== 'text') throw Error()
      const info = lstatSync(path)
      if (!info.isFile() || info.size > 131072 || info.uid !== process.getuid()) throw Error()
      const { answer } = JSON.parse(readFileSync(path, 'utf8'))
      return inbox.resolve(id, answer)
    } finally {
      try { unlinkSync(path) }
      catch (error) { if (error.code !== 'ENOENT') throw error }
    }
  }
  if (command !== 'native-resolve' || !/^[0-7]$/.test(value)) throw Error()
  const item = current(id, expected)
  const options = item.kind === 'approval' ? ['approve', 'reject'] : item.options
  const answer = options?.[Number(value)]
  if (!answer) throw Error()
  return inbox.resolve(id, answer)
}

try { console.log(JSON.stringify(dispatch(process.argv.slice(2)))) }
catch {
  console.error('Unable to confirm the local Inbox request.')
  process.exitCode = 1
}
