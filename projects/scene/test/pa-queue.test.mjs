import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {chmodSync,copyFileSync,mkdirSync,mkdtempSync,readdirSync,rmSync,statSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import test from 'node:test'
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
  for(const invalid of [{action:'enqueue',text:line},{...body,extra:1},{action:'ack',id:'bad'}]){
    assert.equal((await send(invalid)).code,400)
  }
  const {message}=await send(body)
  assert.equal(message.text,line)
  const ack={action:'ack',id:message.id}
  assert.equal((await send(ack,{token:'other'})).code,403)
  assert.equal((await send({...ack,text:line})).code,400)
  assert.deepEqual(await send(ack),{code:200,ok:true})
  assert.equal((await send(ack)).code,409)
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
  assert.equal((await send({action:'ack',id:first.id})).code,409)
  assert.equal((await send({action:'stream',id:first.id,cacheOnly:false,voiceId:'stale'})).code,409)
  assert.equal((await send({action:'ack',id:retry.id})).code,200)
  advance(day-lease-1)
  const second=await next()
  assert.equal(second.text,'Second announcement.')
  advance(2)
  assert.equal(await next(),null)
  assert.equal((await send({action:'ack',id:second.id})).code,200)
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
  assert.equal((await send({action:'ack',id})).code,200)
  assert.equal((await send({...body,cacheOnly:false})).code,409)
  assert.equal(calls.length,2)
})
