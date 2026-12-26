import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {chmodSync,copyFileSync,mkdirSync,mkdtempSync,readdirSync,rmSync,statSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import test from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {createCompany} from '../server/company.mjs'
import {RequestError} from '../server/local.mjs'
import {claim,enqueue} from '../server/pa-queue.mjs'
import {updateSettings} from '../server/settings.mjs'
import {request} from './local-request.mjs'

const day=86_400_000, lease=90_000, epoch=1_900_000_000_000
const line='Attention, builders. The platform is ready.'

function sandbox(t){
  const root=mkdtempSync(join(tmpdir(),'clay-pa-queue-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  return root
}

test('the linked skill reads stdin and returns only a receipt from its own checkout',t=>{
  const root=sandbox(t)
  // Copy the script too. Executing the original would resolve its live catalog.
  const skill='skills/clay-pa/scripts/queue.mjs'
  for(const file of [skill,...['pa-queue','settings','local'].map(name=>'projects/scene/server/'+name+'.mjs')]){
    mkdirSync(dirname(join(root,file)),{recursive:true})
    copyFileSync(new URL('../../../'+file,import.meta.url),join(root,file))
  }
  const link=join(root,'linked-skill')
  symlinkSync(join(root,'skills/clay-pa'),link)
  function run(input,status=0){
    const result=spawnSync(process.execPath,[join(link,'scripts/queue.mjs')],{
      input,encoding:'utf8',cwd:link,timeout:5000,env:{HOME:root}
    })
    assert.equal(result.status,status)
    assert.doesNotMatch(result.stderr+result.stdout,/builders|sentinel/)
    if(status){
      assert.equal(result.stdout,'')
      assert.match(result.stderr,/Could not queue/)
    } else return JSON.parse(result.stdout)
  }
  assert.deepEqual(run('  Attention,  builders. The platform is ready.  \r\n'),{queued:true,pending:1})
  assert.deepEqual(run(line+'\n'),{queued:false,pending:1})
  run('sentinel\nsecond line\n',1)
  assert.deepEqual(readdirSync(join(root,'private')),['pa-queue.sqlite'])
  assert.equal(claim(root).text,line)
})

test('the private queue validates text, caps pending messages and expires old entries',t=>{
  const root=sandbox(t)
  for(const invalid of [null,{},'', '   ', '123!', 'A\nB', 'a'.repeat(24), 'Go. '.repeat(46), 'Invalid <tag>']){
    assert.throws(()=>enqueue(root,invalid,epoch),/public English sentence/)
  }
  for(let i=1;i<=32;i++)assert.deepEqual(enqueue(root,'Line '+i,epoch),{queued:true,pending:i})
  assert.deepEqual(enqueue(root,'Line 1',epoch),{queued:false,pending:32})
  assert.throws(()=>enqueue(root,line,epoch),/full/)
  assert.deepEqual(enqueue(root,line,epoch+day+1),{queued:true,pending:1})
  assert.equal(claim(root,epoch+day+2).text,line)
  const db=join(root,'private/pa-queue.sqlite')
  assert.equal(statSync(db).mode&0o777,0o600)
  chmodSync(db,0o644)
  assert.throws(()=>claim(root,epoch+day+3),/Private file/)
})

async function fixture(t){
  const root=sandbox(t)
  mkdirSync(join(root,'herdr/data'),{recursive:true})
  copyFileSync(new URL('../../../herdr/data/state.example.json',import.meta.url),join(root,'herdr/data/state.json'))
  let at=epoch
  const calls=[],chunks=[],headers={'x-clay-company':'1'}
  const stream=async(dir,text,pa,{cacheOnly,onChunk})=>{
    calls.push({dir,text,pa,cacheOnly})
    if(cacheOnly)throw new RequestError(404,'Cache miss.')
    onChunk(Buffer.from('part A'))
    onChunk(Buffer.from('part B'))
  }
  const api=createCompany({root,now:()=>at,stream,speech:async()=>{throw Error('Unexpected speech request')}})
  t.after(api.close)
  const state=await request(api.handle,{url:'/api/company',headers})
  assert.equal(state.code,200)
  const send=(body,options={})=>request((req,res,next)=>{
    // The request harness accepts a complete Buffer. Capture streamed writes in memory.
    res.write=bytes=>{chunks.push(bytes);return true}
    const end=res.end
    res.end=value=>end(value??Buffer.concat(chunks))
    return api.handle(req,res,next)
  },{url:'/api/company/pa/queue',body,token:state.token,headers,...options})
  return {root,send,calls,chunks,advance:ms=>{at+=ms}}
}

test('queue requests require a local authorized Company page and exact actions',async t=>{
  const {root,send,calls}=await fixture(t)
  enqueue(root,line,epoch)
  const body={action:'claim'}
  for(const options of [{token:undefined},{token:'other'},{ip:'192.0.2.1'},{headers:{}},
    {headers:{'x-clay-company':'1',origin:'https://other.invalid'}}]){
    assert.equal((await send(body,options)).code,403)
  }
  assert.equal((await send(undefined)).code,405)
  assert.equal((await send(body,{headers:{'x-clay-company':'1','content-type':'text/plain'}})).code,415)
  for(const invalid of [{action:'enqueue',text:line},{...body,extra:1},{action:'played',id:'bad'}]){
    assert.equal((await send(invalid)).code,400)
  }
  const {message}=await send(body)
  assert.equal(message.text,line)
  const played={action:'played',id:message.id}
  assert.equal((await send({action:'ack',id:message.id})).code,400)
  assert.equal((await send(played,{token:'other'})).code,403)
  assert.equal((await send({...played,text:line})).code,400)
  assert.deepEqual(await send(played),{code:200,ok:true})
  assert.equal((await send(played)).code,409)
  assert.equal(calls.length,0)
})

test('only one tab holds the FIFO head, expired leases retry and active leases survive daily pruning',async t=>{
  const {root,send,advance,calls}=await fixture(t)
  enqueue(root,line,epoch)
  enqueue(root,'Second announcement.',epoch)
  const next=async()=>(await send({action:'claim'})).message
  const first=await next()
  assert.equal(first.text,line)
  advance(lease-1)
  assert.equal(await next(),null)
  advance(1)
  const retry=await next()
  assert.equal(retry.text,line)
  assert.notEqual(retry.id,first.id)
  assert.equal((await send({action:'played',id:first.id})).code,409)
  assert.equal((await send({action:'stream',id:first.id,cacheOnly:false,voiceId:'stale'})).code,409)
  assert.equal((await send({action:'played',id:retry.id})).code,200)
  advance(day-lease-1)
  const second=await next()
  assert.equal(second.text,'Second announcement.')
  advance(2)
  assert.equal(await next(),null)
  assert.equal((await send({action:'played',id:second.id})).code,200)
  assert.equal(await next(),null)
  assert.equal(calls.length,0)
})

test('stream uses the leased line and selected voice, with no automatic generation on a cache miss',async t=>{
  const {root,send,calls,chunks}=await fixture(t)
  enqueue(root,line,epoch)
  const {message:{id}}=await send({action:'claim'})
  const voiceId='a'.repeat(20)
  const body={action:'stream',id,voiceId,cacheOnly:true}
  assert.equal((await send(body)).code,409)
  const {pa}=updateSettings(root,{pa:{voice:'elevenlabs',voiceId}},0)
  assert.equal((await send({...body,voiceId:'b'.repeat(20)})).code,409)
  assert.equal((await send({...body,cacheOnly:false},{token:'other'})).code,403)
  for(const invalid of [{...body,text:'Replacement.'},{...body,cacheOnly:undefined},{...body,cacheOnly:'false'}]){
    assert.equal((await send(invalid)).code,400)
  }
  assert.deepEqual(calls,[])
  assert.equal((await send(body)).code,404)
  assert.deepEqual(calls,[{dir:root,text:line,pa,cacheOnly:true}])
  assert.deepEqual(chunks,[])
  const explicit=await send({...body,cacheOnly:false})
  assert.deepEqual(explicit,{code:200,audio:Buffer.from('part Apart B')})
  assert.deepEqual(chunks.map(part=>part.toString()),['part A','part B'])
  assert.deepEqual(calls[1],{dir:root,text:line,pa,cacheOnly:false})
  assert.equal((await send({action:'played',id})).code,200)
  assert.equal((await send({...body,cacheOnly:false})).code,409)
  assert.equal(calls.length,2)
})

function queueRows(root) {
  const db=new DatabaseSync(join(root,'private/pa-queue.sqlite'),{readOnly:true})
  try {
    assert.equal(db.prepare('PRAGMA user_version').get().user_version,1)
    return db.prepare('SELECT * FROM messages ORDER BY number').all().map(row=>({...row}))
  } finally {db.close()}
}

function oldQueue(root){
  mkdirSync(join(root,'private'),{recursive:true,mode:0o700})
  const file=join(root,'private/pa-queue.sqlite')
  const db=new DatabaseSync(file)
  chmodSync(file,0o600)
  db.exec(`CREATE TABLE messages (
    number INTEGER PRIMARY KEY, text TEXT NOT NULL UNIQUE, created INTEGER NOT NULL,
    lease TEXT UNIQUE, expires INTEGER NOT NULL DEFAULT 0
  ) STRICT`)
  return db
}

test('migration preserves FIFO, active leases, timestamps and pending duplicates',async t=>{
  const {root,send,advance}=await fixture(t)
  const id='00000000-0000-4000-a000-000000000001'
  const db=oldQueue(root)
  db.prepare('INSERT INTO messages VALUES(?,?,?,?,?)').run(15,line,epoch-500,id,epoch+lease-250)
  db.prepare('INSERT INTO messages VALUES(?,?,?,?,?)').run(21,'Next.',epoch-80,null,0)
  db.close()
  assert.equal(claim(root,epoch),null)
  assert.deepEqual(queueRows(root),[
    {number:15,text:line,created:epoch-500,lease:id,expires:epoch+lease-250,status:'claimed',
      claimed:epoch-250,attempts:1,played:null,dismissed:null},
    {number:21,text:'Next.',created:epoch-80,lease:null,expires:0,status:'queued',
      claimed:null,attempts:0,played:null,dismissed:null},
  ])
  assert.deepEqual(enqueue(root,line,epoch),{queued:false,pending:2})
  advance(1000)
  assert.equal((await send({action:'played',id})).code,200)
  const [played]=queueRows(root)
  assert.equal(played.played,epoch+1000)
  assert.equal(played.lease,null)
  assert.equal(played.expires,0)
  assert.equal(played.status,'played')
  assert.deepEqual(enqueue(root,line,epoch+1000),{queued:true,pending:2})
  assert.equal(claim(root,epoch+1001).text,'Next.')
})

test('an invalid legacy lease rolls the migration back without discarding rows',t=>{
  const root=sandbox(t),db=oldQueue(root)
  db.prepare('INSERT INTO messages VALUES(?,?,?,?,?)').run(15,line,epoch,null,epoch+1)
  db.close()
  assert.throws(()=>claim(root,epoch),/constraint/)
  const saved=new DatabaseSync(join(root,'private/pa-queue.sqlite'),{readOnly:true})
  try {
    assert.equal(saved.prepare('PRAGMA user_version').get().user_version,0)
    assert.equal(saved.prepare('SELECT text FROM messages WHERE number=15').get().text,line)
    assert.equal(saved.prepare('PRAGMA table_info(messages)').all().length,5)
  } finally {saved.close()}
})

test('release and expiry keep the FIFO head, and dismissal never records playback',async t=>{
  const {root,send,advance}=await fixture(t)
  enqueue(root,line,epoch)
  const next=async()=>(await send({action:'claim'})).message.id
  const first=await next()
  advance(10)
  assert.equal((await send({action:'release',id:first})).code,200)
  const [released]=queueRows(root)
  assert.equal(released.status,'queued')
  assert.equal(released.claimed,epoch)
  assert.equal(released.lease,null)
  const retry=await next()
  assert.notEqual(first,retry)
  advance(lease)
  assert.equal((await send({action:'played',id:retry})).code,409)
  assert.equal(queueRows(root)[0].status,'queued')
  const last=await next()
  advance(15)
  assert.equal((await send({action:'dismiss',id:last})).code,200)
  assert.equal((await send({action:'played',id:last})).code,409)
  const [dismissed]=queueRows(root)
  assert.deepEqual(dismissed,{number:1,text:line,created:epoch,lease:null,expires:0,
    status:'dismissed',claimed:epoch+lease+10,played:null,dismissed:epoch+lease+25,attempts:3})
  assert.deepEqual(enqueue(root,line,epoch+lease+25),{queued:true,pending:1})
})

test('private PA history keeps only the latest 128 settlements for at most a day',async t=>{
  const {root,send,advance}=await fixture(t)
  for(let i=0;i<130;i++){
    assert.deepEqual(enqueue(root,line,epoch+i),{queued:true,pending:1})
    const {id}=claim(root,epoch+i)
    assert.equal((await send({action:i%2?'dismiss':'played',id})).code,200)
    advance(1)
  }
  const rows=queueRows(root)
  assert.equal(rows.length,128)
  assert.equal(rows[0].number,3)
  assert.equal(rows.at(-1).number,130)
  assert.equal(claim(root,epoch+day+130),null)
  assert.deepEqual(queueRows(root),[])
})
