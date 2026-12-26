import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {companyPlugin, createCompany, roster} from '../server/company.mjs'
import {createSite,updateMilestone} from '../server/sites.mjs'
import {engines} from '../server/engines.mjs'
import {request} from './local-request.mjs'

function fixture(t,{prepare=()=>{},launch,now,speech,port=5173}={}) {
  const root=mkdtempSync(join(tmpdir(),'company-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  mkdirSync(join(root,'herdr/data'),{recursive:true})
  writeFileSync(join(root,'herdr/data/state.json'),readFileSync(new URL('../../../herdr/data/state.example.json',import.meta.url)))
  const file=join(root,'private/company/company.sqlite')
  const legacy=join(root,'private/company/history.local.json')
  mkdirSync(join(root,'private/company'),{recursive:true})
  prepare({file,legacy})
  const children=[],signals=[]
  const start=launch??(()=>{
    const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough()})
    children.push(child)
    return child
  })
  function open(){
    const api=createCompany({root,file,start,now,speech,port,signal:(_,s)=>signals.push(s)})
    t.after(api.close)
    const send=(body,token,headers={})=>request(api.handle,{url:'/api/company',body,token,headers:{'x-clay-company':'1',host:'localhost:'+port,origin:'http://localhost:'+port,...headers}})
    send.handle=api.handle
    send.close=api.close
    return send
  }
  return {root,file,legacy,children,signals,open,send:open()}
}

test('company rosters expose the configured number of seats, including one reviewer',()=>{
  for(const n of [10,20,50]){
    const workers=roster(n)
    assert.equal(new Set(workers.map(w=>w.id)).size,n)
    assert.equal(workers.filter(w=>w.role==='PR reviewer').length,1)
    assert.ok(workers.every(w=>w.status==='idle' && w.project>=0 && w.project<3))
  }
  assert.throws(()=>roster(100))
})

test('company moves are revision-checked, replayable and survive reopening without starting jobs',async t=>{
  const {send,children,open}=fixture(t)
  const {revision,token}=await send()
  const move={action:'team',worker:'w2',project:2,revision}
  assert.equal((await send(move,'wrong')).code,403)
  assert.equal((await send(move,token,{origin:'https://other.test'})).code,403)
  const before=await send(move,token,{'x-clay-after':String(revision),'x-clay-token':token})
  assert.equal(before.history.length,1)
  assert.equal((await send(move,token)).code,409)
  send.close()
  const {history}=await open()()
  assert.equal(history.length,2)
  assert.equal(history[0].workers[2].project,0)
  assert.deepEqual(history[1].workers.slice(2,6).map(w=>w.project),[2,2,2,2])
  assert.equal(children.length,0)
})

test('library drops assign trusted roles, workflows and experiments once and replay after restart',async t=>{
  const {send,open,children}=fixture(t)
  const {revision,token,templates}=await send()
  assert.deepEqual(templates.find(t=>t.id==='pr-reviewer'),{id:'pr-reviewer',name:'PR reviewer'})
  const stream=await subscribe(send.handle,token)
  const command={action:'assign',template:'pr-reviewer',project:0,revision,commandId:randomUUID()}
  for(const invalid of [{template:'invented'},{template:['builder']},{project:-1},{project:3},
    {project:'0'},{project:1.5},{commandId:undefined}]){
    assert.equal((await send({...command,...invalid},token)).code,400)
  }
  assert.equal((await send(command,'wrong')).code,403)
  const first=await send(command,token)
  assert.equal(first.code,200)
  const reviewer=first.history.at(-1).workers[1]
  assert.deepEqual(reviewer,{...roster(10)[1],project:0,template:'pr-reviewer'})
  assert.equal((await send(command,token)).revision,first.revision)
  assert.equal((await send({...command,template:'builder'},token)).code,409)
  assert.equal((await send({...command,commandId:randomUUID()},token)).code,409)
  assert.deepEqual(stream.data,[refresh,refresh])
  assert.equal((await send({action:'start',worker:reviewer.id,ticket:'clay-ui',revision:first.revision},token)).code,400)
  const workflow=await send({...command,project:1,template:'grill-with-docs',revision:first.revision,commandId:randomUUID()},token)
  const last=await send({...command,project:2,template:'persistent',revision:workflow.revision,commandId:randomUUID()},token)
  assert.deepEqual(last.history.at(-1).workers.filter(w=>w.template).map(w=>[w.project,w.role,w.template]).sort(),
    [[0,'PR reviewer','pr-reviewer'],[1,'Grill with docs','grill-with-docs'],[2,'Fresh vs persistent','persistent']])
  assert.equal(children.length,0)
  send.close()
  const again=open()
  const restored=await again()
  assert.deepEqual(restored.history,last.history)
  assert.equal((await again(command,restored.token)).revision,last.revision)
  assert.equal(children.length,0)
})

test('WebKit accepts every library flavor and keeps the chosen method through SQLite recovery',async t=>{
  const {send,open,children}=fixture(t,{port:5186})
  const {token,revision,templates}=await send()
  const catalog=JSON.parse(readFileSync(new URL('../../../webkit/mods/clay-library/catalog.json',import.meta.url)))
  assert.deepEqual(templates,catalog.map(({id,name})=>({id,name})))
  const drop=(template,revision)=>send({action:'assign',template,project:0,revision,commandId:randomUUID()},token)
  const review=await drop('contract-review',revision)
  const seat=review.history.at(-1).workers[1]
  assert.equal(seat.template,'contract-review')
  const run={action:'start',ticket:'clay-ui'}
  assert.equal((await send({...run,worker:seat.id,revision:review.revision},token)).code,400)
  const assigned=await drop('devin-style',review.revision)
  assert.equal(assigned.code,200)
  assert.equal(children.length,0)
  send.close()
  const reopened=open()
  const state=await reopened()
  const worker=state.history.at(-1).workers.find(w=>w.template==='devin-style')
  assert.equal(worker.role,'Devin-style')
  assert.equal((await reopened({...run,worker:worker.id,revision:state.revision},state.token)).code,200)
  const input=children[0].stdin.read().toString()
  assert.match(input,/Read-only analysis/)
  assert.match(input,/ticket end to end/)
  assert.ok(!input.includes(catalog.find(t=>t.id===worker.template).brief))
  children[0].emit('close',0)
  const original=fixture(t)
  assert.ok(!(await original.send()).templates.some(t=>t.id==='devin-style'))
})

test('library placements prefer local matching roles and protect reserved seats, jobs and completed answers',async t=>{
  const {send,children}=fixture(t)
  const {revision,token}=await send()
  const start={action:'start',worker:'w4',ticket:'clay-ui',revision}
  const active=await send(start,token)
  const drop=(template,project,revision)=>send({action:'assign',template,project,revision,commandId:randomUUID()},token)
  const builder=await drop('builder',0,active.revision)
  assert.equal(builder.history.at(-1).workers[4].status,'working')
  assert.equal(builder.history.at(-1).workers[8].template,'builder')
  children[0].stdout.write('{"type":"item.completed","item":{"type":"agent_message","text":"saved result"}}\n{"type":"turn.completed"}\n')
  children[0].emit('close',0)
  let current=await drop('tester',1,(await send()).revision)
  assert.equal(current.history.at(-1).workers[9].role,'Regression tester')
  for(let i=0;i<5;i++) {
    current=await drop('direct',0,current.revision)
    assert.equal(current.code,200)
  }
  const workers=current.history.at(-1).workers
  assert.deepEqual(workers.slice(0,2),roster(10).slice(0,2))
  assert.equal(workers[4].status,'done')
  assert.equal(workers[8].template,'builder')
  assert.equal(current.results.w4,'saved result')
  assert.equal((await drop('builder',0,current.revision)).code,409)
  assert.equal((await send()).revision,current.revision)
  assert.equal(children.length,1)
})

test('ticket launch, stopping, slot limit and redacted history use fake workers',async t=>{
  const {send,children,signals,file,open}=fixture(t)
  const {revision,token}=await send()
  const start={action:'start',worker:'w2',ticket:'clay-ui',revision}
  assert.equal((await send({...start,worker:'w1',ticket:'swarm-dms'},token)).code,400)
  assert.equal((await send({...start,ticket:'swarm-dms'},token)).code,400)
  for (let i=0;i<3;i++) assert.equal((await send({...start,worker:'w'+(i+2),revision:revision+i},token)).code,200)
  assert.match(children[0].stdin.read().toString(),/clay-ui/)
  assert.equal((await send({...start,revision:revision+3,worker:'w5'},token)).code,409)
  assert.equal((await send({action:'team',worker:'w2',project:1,revision:revision+3},token)).code,409)
  assert.equal(children.length,3)
  await send({action:'stop',worker:'w2',revision:revision+3},token)
  assert.deepEqual(signals,['SIGTERM'])
  children[0].emit('close',null)
  children[1].stdout.write('{"type":"item.completed","item":{"type":"agent_message","text":"test finding"}}\n{"type":"turn.completed"}\n')
  children[1].emit('close',0)
  const current=await send()
  assert.equal(current.history.at(-1).workers[2].status,'idle')
  assert.equal(current.results.w3,'test finding')
  send.close()
  const reopened=open()
  const after=await reopened()
  assert.equal(after.results.w3,'test finding')
  assert.equal(after.history.at(-1).workers[4].status,'interrupted')
  assert.equal(children.length,3)
  reopened.close()
  const db=new DatabaseSync(file,{readOnly:true})
  try {
    assert.deepEqual(db.prepare('SELECT status FROM jobs ORDER BY start_revision').all().map(r=>r.status),
      ['cancelled','done','interrupted'])
    assert.ok(!JSON.stringify(db.prepare('SELECT * FROM events').all()).includes('test finding'))
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
  } finally {db.close()}
})

test('Unity player switches from sample to company build and serves WebAssembly inline',t=>{
  const {root}=fixture(t)
  const dir=join(root,'projects/company-unity')
  const api=engines(root)
  assert.equal(api.available().unity,null)
  for(const build of ['smoke','web']){
    mkdirSync(join(dir,build,'Build'),{recursive:true})
    writeFileSync(join(dir,build,'index.html'),build)
    writeFileSync(join(dir,build,'Build','web.wasm'),'sample')
    assert.equal(api.available().unity,build)
  }
  function head(url){
    const res={writeHead(status,headers){this.statusCode=status;this.headers=headers},end(){}}
    api.handle({method:'HEAD',url},res,()=>assert.fail())
    return res
  }
  const wasm=head('/engines/unity/Build/web.wasm')
  assert.equal(wasm.statusCode,200)
  assert.equal(wasm.headers['Content-Type'],'application/wasm')
  assert.equal(wasm.headers['X-Frame-Options'],'SAMEORIGIN')
  assert.equal(head('/engines/unity/../smoke/index.html').statusCode,404)
})

test('legacy revisions import once, with the original file left untouched',async t=>{
  const source=JSON.stringify([12,13].map(revision=>({revision,label:'old',at:Date.now(),workers:roster(20)})))
  const {send,legacy,open}=fixture(t,{prepare:({legacy})=>writeFileSync(legacy,source)})
  const state=await send()
  assert.deepEqual(state.history.map(s=>s.revision),[12,13])
  assert.equal(state.history[0].workers.length,20)
  await send({action:'size',size:10,revision:13},state.token)
  send.close()
  assert.equal(readFileSync(legacy,'utf8'),source)
  assert.deepEqual((await open()()).history.map(s=>s.revision),[12,13,14])
})

test('claim survives restart, duplicates do not launch and another server cannot steal jobs',async t=>{
  const {send,open,children}=fixture(t)
  const {token,revision}=await send()
  const command={action:'start',worker:'w2',ticket:'clay-ui',revision,commandId:randomUUID()}
  const first=await send(command,token)
  assert.equal(first.code,200)
  assert.throws(open,/locked/)
  assert.equal((await send(command,token)).revision,first.revision)
  assert.equal((await send({...command,worker:'w3'},token)).code,409)
  send.close()
  const second=open()
  const state=await second()
  assert.equal(state.history.at(-1).workers[2].status,'interrupted')
  assert.equal((await second(command,state.token)).revision,state.revision)
  assert.equal(children.length,1)
})

test('failed spawn records a terminal outcome and releases the job slot', async t=>{
  const {send}=fixture(t,{launch:()=>{throw Error('simulated failure')}})
  const {token,revision}=await send()
  assert.equal((await send({action:'start',worker:'w2',ticket:'clay-ui',revision},token)).code,503)
  const state=await send()
  assert.equal(state.history.at(-1).workers[2].status,'failed')
  assert.equal((await send({action:'size',size:20,revision:state.revision},token)).code,200)
})

test('malformed imports roll back, and failed job writes never launch a child',async t=>{
  const {send,open,legacy,file,children}=fixture(t)
  send.close()
  const db=new DatabaseSync(file)
  db.exec('DELETE FROM events')
  db.close()
  const frame={at:1,revision:8,label:'seed',workers:roster(10)}
  writeFileSync(legacy,JSON.stringify([frame,frame]))
  assert.throws(open,/Invalid Company history/)
  const check=new DatabaseSync(file)
  assert.equal(check.prepare('SELECT count(*) AS n FROM events').get().n,0)
  check.exec("CREATE TRIGGER refuse BEFORE INSERT ON jobs BEGIN SELECT RAISE(ABORT, 'unavailable'); END")
  check.close()
  writeFileSync(legacy,JSON.stringify([frame]))
  const next=open()
  const {token,revision}=await next()
  const stream=await subscribe(next.handle,token)
  const response=await next({action:'start',worker:'w2',ticket:'clay-ui',revision},token)
  assert.equal(response.code,503)
  assert.deepEqual(stream.data,[refresh,refresh])
  assert.equal(children.length,0)
  assert.equal((await next()).storageError,true)
  next.close()
  assert.equal((await open()()).revision,8)
})

test('a write failure blocks launches but still lets the operator stop active work',async t=>{
  const {send,open,file,signals,children}=fixture(t)
  send.close()
  const db=new DatabaseSync(file)
  db.exec("CREATE TRIGGER refuse BEFORE INSERT ON events WHEN NEW.kind='stop' BEGIN SELECT RAISE(ABORT, 'full'); END")
  db.close()
  const next=open()
  const {token,revision}=await next()
  const start={action:'start',worker:'w2',ticket:'clay-ui',revision}
  const current=await next(start,token)
  assert.equal(current.code,200)
  assert.equal((await next({action:'stop',worker:'w2',revision:current.revision},token)).code,503)
  assert.deepEqual(signals,['SIGTERM'])
  assert.equal((await next({...start,worker:'w3',revision:current.revision},token)).code,503)
  assert.equal(children.length,1)
  children[0].emit('close',null)
  assert.equal((await next()).history.at(-1).workers[2].status,'idle')
})

test('replacement server acquires SQLite after the previous server closes',async t=>{
  const {root,send}=fixture(t)
  const plugin=companyPlugin(root)
  let handler
  const httpServer=new EventEmitter()
  plugin.configureServer({config:{server:{host:'localhost',port:5173}},httpServer,middlewares:{use:fn=>{handler=fn}}})
  t.after(plugin.closeBundle)
  const get=()=>request(handler,{url:'/api/company',headers:{'x-clay-company':'1'}})
  assert.equal((await get()).code,503)
  send.close()
  assert.equal((await get()).code,200)
  httpServer.emit('close')
  assert.equal((await get()).code,503)
})

const eventPath='/api/company/events'
const refresh='data: refresh\n\n'
async function subscribe(handle,token,host='localhost:5173') {
  const res=Object.assign(new EventEmitter(),{
    data:[],writeHead(status,headers){this.status=status;this.headers=headers},
    write(chunk){this.data.push(chunk);return true},
    end(){this.writableEnded=true;this.emit('finish')},
    destroy(){this.destroyed=true;this.emit('close')},
  })
  const req={url:eventPath,method:'GET',socket:{remoteAddress:'127.0.0.1'},
    headers:{host,'sec-fetch-site':'same-origin','x-clay-company':'1','x-clay-token':token}}
  await handle(req,res,()=>assert.fail('missing event route'))
  assert.equal(res.status,200)
  assert.match(res.headers['Content-Type'],/^text\/event-stream/)
  assert.match(res.headers['Cache-Control'],/no-store/)
  assert.equal(res.headers['Cross-Origin-Resource-Policy'],'same-origin')
  assert.deepEqual(res.data,[refresh])
  return res
}

test('SSE requires a local GET with Company and session headers and never carries job data',async t=>{
  const {send,children,open}=fixture(t)
  const {token,revision}=await send()
  const headers={'x-clay-company':'1','x-clay-token':token}
  for(const overrides of [{'x-clay-company':undefined},{'x-clay-token':undefined},{'x-clay-token':'stale'},
    {origin:'https://other.test'},{'sec-fetch-site':'cross-site'},{host:'localhost:5186'}]) {
    const response=await request(send.handle,{url:eventPath,headers:{...headers,...overrides}})
    assert.equal(response.code,403)
  }
  assert.equal((await request(send.handle,{url:eventPath,headers,ip:'192.0.2.1'})).code,403)
  assert.equal((await request(send.handle,{url:eventPath,headers,body:{action:'size',size:20,revision}})).code,405)
  const active=await subscribe(send.handle,token)
  const detached=await subscribe(send.handle,token)
  detached.destroy()
  const stale=await send({action:'move',worker:'w2',project:1,revision:0},token)
  assert.equal(stale.code,409)
  assert.deepEqual(active.data,[refresh])
  const launch={action:'start',worker:'w2',ticket:'clay-ui',revision,commandId:randomUUID()}
  assert.equal((await send(launch,token)).code,200)
  assert.equal((await send(launch,token)).code,200)
  assert.deepEqual(active.data,[refresh,refresh])
  children[0].stdout.write('{"type":"item.completed","item":{"type":"agent_message","text":"private answer"}}\n{"type":"turn.completed"}\n')
  children[0].emit('close',0)
  assert.equal((await send()).results.w2,'private answer')
  assert.deepEqual(active.data,[refresh,refresh,refresh])
  assert.deepEqual(detached.data,[refresh])
  send.close()
  assert.equal(active.writableEnded,true)
  const next=open()
  assert.equal((await request(next.handle,{url:eventPath,headers})).code,403)
  await subscribe(next.handle,(await next()).token)
})

test('a stalled SSE tab cannot block a committed move or subsequent subscribers',async t=>{
  const {send}=fixture(t)
  const {token,revision}=await send()
  const stalled=await subscribe(send.handle,token)
  stalled.write=()=>false
  const live=await subscribe(send.handle,token)
  assert.equal((await send({action:'move',worker:'w3',project:2,revision},token)).code,200)
  assert.equal(stalled.destroyed,true)
  assert.deepEqual(live.data,[refresh,refresh])
  assert.equal((await send()).history.at(-1).workers[3].project,2)
})

test('dedicated 5186 Vite instance bootstraps via Company GET and closes its SSE stream',async t=>{
  const {root,send}=fixture(t)
  send.close()
  const plugin=companyPlugin(root)
  let handle
  const httpServer=new EventEmitter()
  plugin.configureServer({config:{server:{host:'127.0.0.1',port:5186}},httpServer,middlewares:{use:f=>{handle=f}}})
  t.after(plugin.closeBundle)
  const headers={host:'127.0.0.1:5186','x-clay-company':'1'}
  assert.equal((await request(handle,{url:eventPath,headers})).code,403)
  const {token}=await request(handle,{url:'/api/company',headers})
  const stream=await subscribe(handle,token,headers.host)
  httpServer.emit('close')
  assert.equal(stream.writableEnded,true)
  assert.equal((await request(handle,{url:eventPath,headers})).code,503)
})

test('SQLite replays the previous local night beyond 500 changes and the rolling day across restarts',async t=>{
  const local=(day,hour,minute=0)=>new Date(2026,11,day,hour,minute).getTime()
  let now=local(26,23,30)
  const rows=[local(25,20),local(25,21,59),local(25,22),local(25,22,1),
    ...Array.from({length:510},(_,i)=>local(26,0)+i*30000),local(26,7),local(26,16)]
    .map((at,i)=>({revision:i+1,at,label:'history',workers:roster(10)}))
  const {send,open,children}=fixture(t,{now:()=>now,prepare:({legacy})=>writeFileSync(legacy,JSON.stringify(rows))})
  const initial=await send()
  assert.equal(initial.first,2)
  assert.equal(initial.history.length,rows.length-1)
  assert.equal(initial.history[1].at,local(25,22))
  assert.equal(initial.history.at(-2).at,local(26,7))
  const delta={'x-clay-token':initial.token,'x-clay-after':String(initial.revision)}
  assert.deepEqual((await send(undefined,undefined,delta)).history,[])
  const command={action:'move',worker:'w2',project:1,revision:initial.revision}
  const changed=await send(command,initial.token,delta)
  assert.deepEqual(changed.history.map(row=>row.revision),[rows.length+1])
  send.close()
  const reopened=open()
  const restored=await reopened(undefined,undefined,delta)
  assert.equal(restored.first,2)
  assert.equal(restored.history.length,rows.length)
  assert.equal(restored.history.at(-1).workers[2].project,1)
  // At midday a 24-hour view needs events before the previous evening.
  now=local(27,12)
  const midday=await reopened()
  assert.deepEqual(midday.history.map(row=>row.at),[local(26,7),local(26,16),local(26,23,30)])
  now=local(30,12)
  const quiet=await reopened()
  assert.equal(quiet.history.length,1)
  assert.equal(quiet.first,changed.revision)
  assert.equal(children.length,0)
})

test('v1 database gains the time index without losing the current revision',async t=>{
  const {send,open,file}=fixture(t)
  const before=await send()
  send.close()
  const old=new DatabaseSync(file)
  try {old.exec('DROP INDEX events_by_time; PRAGMA user_version=1')} finally {old.close()}
  const upgraded=open()
  assert.deepEqual((await upgraded()).history,before.history)
  upgraded.close()
  const db=new DatabaseSync(file,{readOnly:true})
  try {
    assert.equal(db.prepare('PRAGMA user_version').get().user_version,2)
    assert.ok(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='index' AND name='events_by_time'").get())
  } finally {db.close()}
})

test('a new site, milestones and assignment persist and agree across city and overview',async t=>{
  const {root,send,children,open}=fixture(t)
  const overview=api=>request(api.handle,{url:'/api/company/overview',headers:{'x-clay-company':'1'}})
  const {revision,token}=await send()
  const original=readFileSync(join(root,'herdr/data/state.json'))
  assert.equal((await overview(send)).assignments.length,0)
  assert.throws(()=>createSite(root,'clay','Duplicate'))
  assert.throws(()=>createSite(root,'clay-ui','Ticket collision'))
  createSite(root,'test-site','New build',['Foundation','Roof'])
  assert.throws(()=>createSite(root,'test-site','Duplicate'))
  assert.throws(()=>updateMilestone(root,'test-site',1,'invented'))
  updateMilestone(root,'test-site',1,'done')
  const current=await send()
  assert.equal(current.projects[3],'New build')
  assert.deepEqual(current.progress[3].map(m=>m.status),['done','open'])
  const assigned=await send({action:'assign',project:3,template:'builder',revision,commandId:randomUUID()},token)
  assert.equal(assigned.code,200)
  assert.equal(children.length,0)
  const view=await overview(send)
  assert.equal(view.assignments.length,1)
  assert.equal(view.assignments[0].goal,'test-site')
  assert.equal(view.board.tickets.find(t=>t.id==='test-site-t1').status,'done')
  assert.ok(view.board.history.some(h=>h.added.includes('test-site-t2')))
  for(const key of ['token','results','history','settings'])assert.equal(key in view,false)
  const worker=view.assignments[0].id
  const launch=await send({action:'start',worker,ticket:'test-site-t2',revision:assigned.revision},token)
  assert.equal(launch.code,200)
  assert.equal((await overview(send)).assignments[0].status,'working')
  assert.equal(children.length,1)
  children[0].emit('close',0)
  send.close()
  const next=open()
  assert.equal((await next()).projects[3],'New build')
  assert.equal((await overview(next)).assignments[0].ticket,'test-site-t2')
  assert.deepEqual(readFileSync(join(root,'herdr/data/state.json')),original)
  assert.equal((await request(next.handle,{url:'/api/company/overview'})).code,403)
})

test('voice preferences have independent revisions and speech requires a local scoped request',async t=>{
  const calls=[]
  const {send,open}=fixture(t,{speech:async (_,index,pa,options)=>{
    calls.push([index,pa.voice,options.cacheOnly])
    return Buffer.from('mock')
  }})
  const {token,revision,settings}=await send()
  assert.deepEqual(Object.keys(settings).sort(),['pa','revision'])
  const change={action:'voice',voice:'elevenlabs',settingsRevision:settings.revision,revision}
  const speak=(payload,auth=token)=>request(send.handle,{url:'/api/company/pa',token:auth,body:payload,headers:{'x-clay-company':'1'}})
  const line={index:1,voiceId:settings.pa.voiceId,cacheOnly:true}
  assert.equal((await speak(line)).code,409)
  assert.equal((await send(change,'wrong')).code,403)
  const after=await send(change,token)
  assert.equal(after.revision,revision)
  assert.equal(after.settings.pa.voice,'elevenlabs')
  assert.equal((await send(change,token)).code,409)
  assert.equal((await speak(line,'wrong')).code,403)
  assert.equal((await speak({...line,text:'untrusted'})).code,400)
  assert.equal((await speak({...line,cacheOnly:0})).code,400)
  assert.equal((await speak({...line,voiceId:'untrusted'})).code,409)
  assert.deepEqual(calls,[])
  assert.equal((await speak(line)).audio.toString(),'mock')
  assert.equal((await speak({...line,cacheOnly:false})).code,200)
  assert.deepEqual(calls,[[1,'elevenlabs',true],[1,'elevenlabs',false]])
  send.close()
  assert.deepEqual((await open()()).settings,after.settings)
})
