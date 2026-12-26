import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { RequestError } from './local.mjs'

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
    throw new RequestError(503, 'Worker launch needs a POSIX host and a checkout without project Codex configuration.')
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
