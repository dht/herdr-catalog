import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { request } from './local-request.mjs'
import { fileURLToPath } from 'node:url'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'
import { createOrbit, launch, orbitPlugin } from '../server/orbit.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const scene = fileURLToPath(new URL('../', import.meta.url))
const command = {action:'start', worker:'writer', goal:'clay', task:'Review the schedule.'}

function sandbox() {
  const children = [], signals = []
  const boundary = {
    start: cwd => launch(cwd, (cmd, args, options) => {
      const child = Object.assign(new EventEmitter(), {
        stdin: new PassThrough(), stdout: new PassThrough(), cmd, args, options
      })
      children.push(child)
      return child
    }),
    signal: (child, signal) => signals.push([children.indexOf(child), signal]),
  }
  return { children, signals, boundary }
}

function fixture(t) {
  const f = sandbox()
  const api = createOrbit({root,workers:async()=>[{id:'writer'},{id:'critic'}], ...f.boundary})
  t.after(api.close)
  return {...f, ...api}
}

test('Origin, local socket, Host, fetch metadata and both CSRF checks precede every launch', async t => {
  const {handle,children} = fixture(t)
  const {token} = await request(handle)
  assert.ok(token)
  for (const overrides of [
    {headers:{host:'evil.test:5173'}}, {headers:{origin:'http://localhost:5174'}},
    {ip:'192.168.1.8'}, {headers:{origin:'null'}}, {headers:{origin:undefined}},
    {headers:{'sec-fetch-site':'cross-site'}}, {headers:{'x-clay-orbit':undefined}},
    {token:'wrong'}, {token:undefined},
  ]) assert.equal((await request(handle,{body:command,token,...overrides})).code,403)
  for (const headers of [{origin:'http://other.test'},{'sec-fetch-site':undefined},{'x-clay-orbit':'0'}]) {
    const denied = await request(handle,{headers})
    assert.equal(denied.code,403)
    assert.equal(denied.token,undefined)
  }
  assert.equal((await request(handle,{body:command,token,headers:{'content-type':'text/plain'}})).code,415)
  assert.equal((await request(handle,{body:'z'.repeat(25000),token})).code,413)
  for (const body of ['{', [], {...command,worker:'unknown'}, {...command,goal:'wrong'},
    {...command,args:['extra']}, {...command,task:'  '}, {...command,task:'x'.repeat(4001)}])
    assert.equal((await request(handle,{body,token})).code,400)
  assert.equal(children.length,0)
})

test('isolated CLI arguments, stdin task, bounded final answer only, concurrent worker guard', async t => {
  const {handle,children} = fixture(t)
  const {token} = await request(handle)
  const body = {...command,task:'--version; sample value'}
  const responses = await Promise.all([1,2].map(()=>request(handle,{token,body})))
  assert.deepEqual(responses.map(r=>r.code).sort(),[200,409])
  assert.equal(children.length,1)
  const [child] = children
  assert.equal(child.cmd,'codex')
  assert.equal(child.options.cwd,root)
  assert.equal(child.options.shell,false)
  assert.equal(child.options.detached,true)
  assert.equal(child.options.stdio[2],'ignore')
  assert.equal(child.args[child.args.indexOf('--sandbox')+1],'read-only')
  for (const flag of ['--ephemeral','--no-daemon','--ignore-user-config','mcp_servers={}','plugins','apps']) assert.ok(child.args.includes(flag))
  assert.equal(child.args.includes(body.task),false)
  assert.ok(child.stdin.read().toString().includes(body.task))
  assert.equal((await request(handle)).jobs[0].status,'working')
  child.stdout.write('{"type":"item.completed","item":{"type":"command_execution","text":"private"}}\n')
  child.stdout.write('{"type":"item.completed","item":{"type":"agent_message","text":"result ')
  child.stdout.write('z'.repeat(8000)+'"}}\n{"type":"turn.completed"}\n')
  child.emit('close',0)
  const {jobs:[job]} = await request(handle)
  assert.equal(job.status,'done')
  assert.equal(job.result.length,6000)
  assert.match(job.result,/^result /)
  assert.doesNotMatch(JSON.stringify(job),/private|sample value/)
})

test('refresh recovers jobs, stale cancellation rejected, shutdown affects only owned live workers', async t => {
  const {handle,children,signals,close,busy} = fixture(t)
  const {token} = await request(handle)
  assert.equal(busy(),false)
  await request(handle,{body:command,token})
  assert.equal(busy(),true)
  const {jobs:[job]} = await request(handle)
  const body = {action:'stop',id:job.id,worker:job.worker}
  assert.equal((await request(handle,{token,body:{...body,id:'wrong'}})).code,409)
  assert.equal((await request(handle,{token,body})).jobs[0].status,'stopping')
  assert.deepEqual(signals,[[0,'SIGTERM']])
  assert.equal(busy(),true)
  assert.equal((await request(handle,{token,body:command})).code,409)
  children[0].emit('close',null)
  assert.equal(busy(),false)
  assert.equal((await request(handle)).jobs[0].status,'cancelled')
  assert.equal((await request(handle,{token,body:command})).code,200)
  assert.equal((await request(handle,{token,body})).code,409)
  close()
  assert.deepEqual(signals,[[0,'SIGTERM'],[1,'SIGKILL']])
})

test('no process diagnostics or credential-like output in status', async t => {
  const {handle,children} = fixture(t)
  const {token} = await request(handle)
  await request(handle,{token,body:command})
  children[0].emit('error', Error('private path'))
  const failure = await request(handle)
  assert.equal(failure.jobs[0].status,'failed')
  assert.doesNotMatch(JSON.stringify(failure),/private path/)
  await request(handle,{token,body:command})
  children[1].stdout.write('{"type":"item.completed","item":{"type":"agent_message","text":"password=private"}}\n{"type":"turn.completed"}\n')
  children[1].emit('close',0)
  assert.doesNotMatch(JSON.stringify(await request(handle)),/private/)
})

test('Vite development plugin resolves real crew and state, no listening port or paid call', async t => {
  const {children,signals,boundary} = sandbox()
  const cacheDir = await mkdtemp(join(tmpdir(),'orbit-vite-'))
  t.after(() => rm(cacheDir,{recursive:true,force:true}))
  const vite = await createServer({
    root:scene, cacheDir, configFile:false, plugins:[orbitPlugin(root,boundary)],
    server:{host:'localhost',port:5173,hmr:false,ws:false,watch:null,preTransformRequests:false},
    optimizeDeps:{noDiscovery:true,include:[]}, logLevel:'error'
  })
  t.after(() => vite.close())
  const {token} = await request(vite.middlewares)
  assert.equal((await request(vite.middlewares,{token,body:command})).code,200)
  assert.equal(children.length,1)
  const {jobs:[job]} = await request(vite.middlewares)
  const result = await request(vite.middlewares,{token,body:{action:'stop',worker:job.worker,id:job.id}})
  assert.equal(result.jobs[0].status,'stopping')
  assert.deepEqual(signals,[[0,'SIGTERM']])
  children[0].emit('close',null)
})

test('actual project config serves a local snapshot and resolves state without a valid job', async t => {
  const cacheDir = await mkdtemp(join(tmpdir(),'orbit-config-'))
  t.after(() => rm(cacheDir,{recursive:true,force:true}))
  const vite = await createServer({
    root:scene, cacheDir, server:{hmr:false,ws:false,watch:null,preTransformRequests:false},
    optimizeDeps:{noDiscovery:true,include:[]}, logLevel:'error',
  })
  t.after(() => vite.close())
  const {token,jobs} = await request(vite.middlewares)
  assert.ok(token)
  assert.deepEqual(jobs,[])
  const detail = await request(vite.middlewares,{url:'/api/clay/tickets/clay-ui'})
  assert.equal(detail.ticket.id,'clay-ui')
  assert.equal(detail.project.id,'clay')
  const response = await request(vite.middlewares,{token,body:{...command,goal:null,worker:null}})
  assert.equal(response.code,400)
  assert.equal(response.error,'Unknown worker or epic.')
})
