import { createHash, randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { localRequest, respond, RequestError, parse } from './local.mjs'

const revision = record => createHash('sha256').update(JSON.stringify(record)).digest('hex')
const errors = new Map([
  [400, 'Check the selected response and try again.'],
  [404, 'This request is no longer available.'],
  [409, 'This request changed. Review the latest version before replying.'],
])

export function inboxApi(root, recordsPath = join(root, 'herdr/data/inbox/records')) {
  const token = randomBytes(32).toString('hex')
  let inbox
  return async (req, res, next) => {
    if (req.url !== '/api/inbox') return next()
    const deny = () => respond(res, 403, { error: 'Refresh the local Inbox to reconnect.' })
    if (!localRequest(req) || req.headers['x-clay-inbox'] !== '1') return deny()
    if (!['GET', 'POST'].includes(req.method)) return respond(res, 405, { error: 'Method not allowed.' })
    if (req.method === 'POST' && req.headers['x-clay-token'] !== token) return deny()
    try {
      if (!inbox) {
        const { createInbox } = await import(/* @vite-ignore */ pathToFileURL(join(root, 'scripts/inbox.mjs')).href)
        inbox = createInbox(recordsPath)
      }
      if (req.method === 'POST') {
        const body = await parse(req)
        if (Object.keys(body).sort().join(',') !== 'answer,id,revision' ||
            typeof body.id !== 'string' || !body.id || typeof body.answer !== 'string' ||
            typeof body.revision !== 'string') throw new RequestError(400, errors.get(400))
        const current = inbox.get(body.id)
        if (current.status !== 'pending' || revision(current) !== body.revision)
          throw new RequestError(409, errors.get(409))
        inbox.resolve(body.id, body.answer)
      }
      const records = inbox.list({ all: true }).map(record => ({ ...record, revision: revision(record) }))
      respond(res, 200, { token, records })
    } catch (error) {
      if (error instanceof RequestError) return respond(res, error.code, { error: error.message })
      if (errors.has(error.status)) return respond(res, error.status, { error: errors.get(error.status) })
      respond(res, 503, { error: 'Local Inbox unavailable. Check the records and try again.' })
    }
  }
}

export function inboxPlugin(root) {
  return {
    name: 'clay-inbox', apply: 'serve',
    configureServer(server) {
      const { host, port } = server.config.server
      if (!server.httpServer || port !== 5173 || !['localhost', '127.0.0.1', '::1'].includes(host)) return
      server.middlewares.use(inboxApi(root))
    },
  }
}
