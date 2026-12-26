import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { localRequest, respond, RequestError, parse } from './local.mjs'
import { ticketApi } from './tickets.mjs'
import { sceneControl } from './control.mjs'

const args = [
  '--no-daemon', '--ask-for-approval', 'on-request', 'exec', '--sandbox', 'read-only',
  '--ephemeral', '--ignore-user-config', '--web-search', 'disabled',
  '--no-read-memories', '--no-subagents', '-c', 'mcp_servers={}',
  ...['apps', 'plugins', 'hooks', 'browser_use', 'in_app_browser', 'skill_mcp_dependency_install',
    'multi_agent_v2', 'shell_snapshot'].flatMap(feature => ['--disable', feature]),
  '--json', '-',
]

export function launch(root, spawnCLI = spawn) {
  // CLI identity comes from the local login, never the browser or the Vite environment.
  if (process.platform === 'win32' || existsSync(join(root, '.codex/config.toml')))
    throw new RequestError(503, 'Orbit needs a POSIX host and a checkout without project Codex configuration.')
  return spawnCLI('codex', args, {
    cwd: root, shell: false, detached: true, stdio: ['pipe', 'pipe', 'ignore'],
    env: { HOME: homedir(), PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin', LANG: 'en_US.UTF-8' },
  })
}

export function signalGroup(child, signal) {
  if (!Number.isSafeInteger(child.pid) || child.pid <= 1 || child.exitCode != null || child.signalCode != null) return
  try { process.kill(-child.pid, signal) } catch (error) {
    if (error.code !== 'ESRCH') child.kill(signal)
  }
}

// Never forward stderr, raw CLI output, command arguments or tool events.
function finalAnswer(text) {
  if (/(?:-----BEGIN [^\n]*PRIVATE KEY|\b(?:sk-|gh[pors]_|github_pat_|AKIA|xox[baprs]-)[\w-]{10,}|\b(?:bearer|basic)\s+[\w.+\/=~-]{12,}|(?:password|secret|token|api[_-]?key)["']?\s*[:=])/i.test(text))
    return 'Response withheld because it may contain credentials.'
  return text.length > 6000 ? text.slice(0, 5999) + '…' : text
}

export function track(child, job, signal) {
  let buffer = '', skip = false, answer = '', complete = false, force
  function line(raw) {
    let event
    try { event = JSON.parse(raw) } catch { return }
    if (event?.type === 'item.completed' && event.item?.type === 'agent_message'
        && typeof event.item.text === 'string') answer = finalAnswer(event.item.text)
    if (event?.type === 'turn.completed') complete = true
    if (event?.type === 'turn.failed') complete = false
  }
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', chunk => {
    for (const fragment of chunk.split(/(?<=\n)/)) {
      skip ||= buffer.length + fragment.length > 256 * 1024
      if (!skip) buffer += fragment
      if (fragment.endsWith('\n')) {
        if (!skip) line(buffer)
        skip = false
        buffer = ''
      }
    }
  })
  function finish(code) {
    clearTimeout(force)
    if (job.status === 'stopping') job.status = 'cancelled'
    else if (job.status === 'working') {
      if (!skip && buffer) line(buffer)
      if (code === 0 && complete && answer) {
        job.status = 'done'
        job.result = answer
      } else {
        job.status = 'failed'
        job.error = 'Codex did not finish. Check the local CLI version, login and plan access.'
      }
    }
    answer = buffer = ''
  }
  child.once('error', () => finish(null))
  child.once('close', finish)
  child.stdin.on('error', () => {}) // The CLI can exit before consuming stdin.
  return function stop(immediate = false) {
    if (!['working','stopping'].includes(job.status)) return
    job.status = 'stopping'
    clearTimeout(force)
    signal(child, immediate ? 'SIGKILL' : 'SIGTERM')
    if (!immediate && job.status === 'stopping') {
      force = setTimeout(() => {
        if (job.status === 'stopping') signal(child, 'SIGKILL')
      }, 2500)
      force.unref()
    }
  }
}

export function createOrbit({ root, workers, start = launch, signal = signalGroup }) {
  const token = randomBytes(32).toString('hex')
  const jobs = new Map()
  let closed = false
  const state = () => ({ token, jobs: Array.from(jobs.values(), entry => entry.job) })
  async function change(body) {
    const { action, worker, goal, task, id } = body
    const keys = Object.keys(body).sort().join(',')
    if (action === 'stop' && keys === 'action,id,worker') {
      const entry = jobs.get(worker)
      if (!entry || entry.job.id !== id || entry.job.status !== 'working')
        throw new RequestError(409, 'This worker no longer has that running job.')
      entry.stop()
      return
    }
    if (action !== 'start' || keys !== 'action,goal,task,worker' || typeof task !== 'string'
        || task.includes('\0') || !task.trim() || task.trim().length > 4000)
      throw new RequestError(400, 'Enter a task between 1 and 4,000 characters.')
    const crew = await workers()
    const { goals } = JSON.parse(readFileSync(join(root, 'herdr/data/state.json'), 'utf8'))
    const project = goals.find(g => g.id === goal)
    if (!project || !crew.some(person => person.id === worker))
      throw new RequestError(400, 'Unknown worker or epic.')
    // Keep check and launch synchronous, even if two submissions arrive together.
    if (closed) throw new RequestError(503, 'Server is shutting down.')
    if (['working','stopping'].includes(jobs.get(worker)?.job.status))
      throw new RequestError(409, 'Worker already busy. Stop the current job or wait for it to finish.')
    const child = start(root)
    const job = { id: randomUUID(), worker, goal, started: Date.now(), status: 'working' }
    jobs.set(worker, { job, stop: track(child, job, signal) })
    child.stdin.end([
      'Read-only Scratchpad analysis. Stay in this checkout. Never read or return secrets, private files, credentials or personal records.',
      'Do not modify files, contact services, or launch other agents. Give a concise answer under 6000 characters.',
      'Epic: ' + project.title,
      'Task: ' + task.trim(),
    ].join('\n'))
  }
  async function handle(req, res, next) {
    if (req.url !== '/api/orbit') return next()
    const deny = () => respond(res, 403, { error: 'Use the local Orbit page and refresh to reconnect.' })
    if (!localRequest(req) || req.headers['x-clay-orbit'] !== '1') return deny()
    if (req.method === 'GET') return respond(res, 200, state())
    if (req.method !== 'POST') return respond(res, 405, { error: 'Method not allowed.' })
    if (req.headers['x-clay-token'] !== token) return deny()
    try {
      await change(await parse(req))
      respond(res, 200, state())
    } catch (err) {
      if (err instanceof RequestError) respond(res, err.code, { error: err.message })
      else respond(res, 500, { error: 'Unable to process the local job.' })
    }
  }
  function close() {
    closed = true
    for (const { stop } of jobs.values()) stop(true)
    jobs.clear()
  }
  function busy() {
    for (const { job } of jobs.values()) {
      if (job.status === 'working' || job.status === 'stopping') return true
    }
    return false
  }
  return { handle, close, busy }
}

export function orbitPlugin(root, processBoundary = {}) {
  let api
  return {
    name: 'clay-orbit', apply: 'serve',
    configureServer(server) {
      const { host, port } = server.config.server
      if (!['localhost', '127.0.0.1', '::1'].includes(host) || port !== 5173 || !server.httpServer) return
      api = createOrbit({ ...processBoundary, root, workers: async () => (await server.ssrLoadModule('/src/data.ts')).people })
      server.middlewares.use(ticketApi(root))
      server.middlewares.use(api.handle)
      sceneControl(server, api)
      server.httpServer.once('close', api.close)
      process.once('exit', api.close)
    },
    closeBundle() {
      if (!api) return
      process.off('exit', api.close)
      api.close()
    },
  }
}
