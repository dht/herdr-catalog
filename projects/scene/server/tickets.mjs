import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { localRequest, respond } from './local.mjs'

const idPattern = /^[a-z][a-z0-9-]{0,63}$/
const statuses = new Set(['open', 'active', 'blocked', 'done'])

function validFilters(params, keys) {
  for (const [key, value] of params) {
    if (!keys.includes(key) || params.getAll(key).length > 1) return false
    if (key === 'status' ? !statuses.has(value) : !idPattern.test(value)) return false
  }
  return true
}

export function ticketApi(root, snapshot) {
  const file = join(root, 'herdr/data/state.json')
  return async (req, res, next) => {
    if (!req.url.startsWith('/api/clay/')) return next()
    if (!localRequest(req) || req.headers['x-clay-read'] !== '1')
      return respond(res, 403, { error: 'Use a local same-origin Clay request.' })
    if (req.method !== 'GET') return respond(res, 405, { error: 'Only GET is supported.' })
    const { pathname, searchParams } = new URL(req.url, 'http://localhost')
    const [, , , resource, id, extra] = pathname.split('/')
    if (extra !== undefined || !['projects', 'efforts', 'tickets'].includes(resource) ||
        (id !== undefined && (resource !== 'tickets' || !idPattern.test(id))))
      return respond(res, 404, { error: 'Unknown resource.' })
    const keys = resource === 'efforts' ? ['project'] : resource === 'tickets' && !id ? ['effort', 'status'] : []
    if (!validFilters(searchParams, keys)) return respond(res, 400, { error: 'Unsupported filter.' })
    try {
      // Only select public board fields. Read a single fresh snapshot per request.
      const state = snapshot ? await snapshot() : JSON.parse(await readFile(file, 'utf8'))
      const projects = state.goals.map(({id, title, emoji, codename, kind}) => ({id, title, emoji, codename, kind}))
      const efforts = state.efforts.map(({id, title, goal}) => ({id, title, goal}))
      const tickets = state.tickets.map(({id, title, effort, status, doneWhen, next, phases, completedPhases}) =>
        ({id, title, effort, status, doneWhen, next, phases, completedPhases}))
      if (resource === 'projects') return respond(res, 200, { projects })
      if (resource === 'efforts') {
        const project = searchParams.get('project')
        return respond(res, 200, { efforts: efforts.filter(e => !project || e.goal === project) })
      }
      if (id) {
        const ticket = tickets.find(t => t.id === id)
        if (!ticket) return respond(res, 404, { error: 'Unknown ticket.' })
        const effort = efforts.find(e => e.id === ticket.effort)
        const project = projects.find(p => p.id === effort?.goal)
        if (!project || !effort) throw Error('Missing parent')
        return respond(res, 200, { ticket, effort, project })
      }
      const effort = searchParams.get('effort')
      const status = searchParams.get('status')
      return respond(res, 200, {
        tickets: tickets.filter(t => (!effort || t.effort === effort) && (!status || t.status === status)),
      })
    } catch {
      return respond(res, 503, { error: 'Clay records unavailable.' })
    }
  }
}
