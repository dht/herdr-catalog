import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { controlCommand } from '../server/control.mjs'
import { launch, track } from '../server/worker-runner.mjs'
import { request } from './local-request.mjs'

test('scene shutdown checks only its own Company workers and refuses active jobs', () => {
  const stopped = []
  const busy = { busy: () => true, close: () => stopped.push('busy') }
  const idle = { busy: () => false, close: () => stopped.push('idle') }
  assert.equal(controlCommand('?', busy), 'busy')
  assert.equal(controlCommand('!', busy), 'busy')
  assert.equal(controlCommand('?', idle), 'running')
  assert.equal(controlCommand('!!', idle), undefined)
  assert.deepEqual(stopped, [])
  assert.equal(controlCommand('!', idle), 'stopping')
  assert.deepEqual(stopped, ['idle'])
})

test('local worker runner isolates CLI options and limits results to bounded final answers', () => {
  const child = launch(tmpdir(), (cmd, args, options) => {
    assert.equal(cmd,'codex')
    assert.equal(options.cwd,tmpdir())
    assert.equal(options.shell,false)
    assert.equal(options.detached,true)
    assert.equal(options.stdio[2],'ignore')
    assert.equal(args[args.indexOf('--sandbox')+1],'read-only')
    for (const flag of ['--ephemeral','--no-daemon','--ignore-user-config','mcp_servers={}','plugins','apps'])
      assert.ok(args.includes(flag))
    return Object.assign(new EventEmitter(), { stdin:new PassThrough(), stdout:new PassThrough() })
  })
  const job = {status:'working'}
  track(child, job, assert.fail)
  child.stdout.write('{"type":"item.completed","item":{"type":"command_execution","text":"private"}}\n')
  child.stdout.write('{"type":"item.completed","item":{"type":"agent_message","text":"result ')
  child.stdout.write('z'.repeat(8000)+'"}}\n{"type":"turn.completed"}\n')
  child.emit('close',0)
  assert.equal(job.status,'done')
  assert.equal(job.result.length,6000)
  assert.match(job.result,/^result /)
  assert.doesNotMatch(JSON.stringify(job),/private/)
})

test('worker status excludes diagnostics and credential-like output', () => {
  for (const failure of [true,false]) {
    const child = Object.assign(new EventEmitter(), { stdin:new PassThrough(), stdout:new PassThrough() })
    const job = {status:'working'}
    track(child, job, assert.fail)
    if (failure) child.emit('error',Error('private path'))
    else {
      child.stdout.write('{"type":"item.completed","item":{"type":"agent_message","text":"password=private"}}\n{"type":"turn.completed"}\n')
      child.emit('close',0)
    }
    assert.equal(job.status,failure?'failed':'done')
    assert.doesNotMatch(JSON.stringify(job),/private/)
  }
})

test('actual Vite configuration keeps read-only tickets and omits the retired worker plugin', async t => {
  const cacheDir = await mkdtemp(join(tmpdir(),'scene-config-'))
  t.after(() => rm(cacheDir,{recursive:true,force:true}))
  const vite = await createServer({
    root:fileURLToPath(new URL('../', import.meta.url)), cacheDir,
    server:{hmr:false,ws:false,watch:null,preTransformRequests:false},
    optimizeDeps:{noDiscovery:true,include:[]}, logLevel:'error',
  })
  t.after(() => vite.close())
  assert.ok(!vite.config.plugins.some(plugin=>plugin.name==='clay-orbit'))
  const detail = await request(vite.middlewares,{url:'/api/clay/tickets/clay-ui'})
  assert.equal(detail.ticket.id,'clay-ui')
  assert.equal(detail.project.id,'clay')
})

test('WebKit and the default scene server use independent Vite dependency caches', async () => {
  const {resolveConfig} = await import('vite')
  const root = fileURLToPath(new URL('../', import.meta.url))
  const config = server => resolveConfig({root,server,logLevel:'silent'},'serve')
  const webkit = await config({host:'127.0.0.1',port:5186})
  const standard = await config({host:'localhost',port:5173})
  assert.equal(webkit.cacheDir,join(root,'node_modules/.vite-webkit'))
  assert.equal(standard.cacheDir,join(root,'node_modules/.vite'))
})
