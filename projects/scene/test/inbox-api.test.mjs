import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { createServer } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createInbox } from '../../../scripts/inbox.mjs'
import { inboxApi } from '../server/inbox.mjs'
import { request } from './local-request.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const scene = join(root,'projects/scene')
const url = '/api/inbox'
const headers = { 'x-clay-inbox':'1' }

async function temporary(t) {
  const folder=await mkdtemp(join(tmpdir(),'inbox-check-'))
  t.after(()=>rm(folder,{recursive:true,force:true}))
  return folder
}

test('Inbox requires local browser metadata, a separate token, matching revision and valid explicit answer',async t=>{
  const folder=await temporary(t)
  const store=createInbox(folder)
  const ask={title:'Choose a route',asker:'demo',context:'Test data',kind:'choice',options:['A','B']}
  const {id}=store.ask(ask)
  const handle=inboxApi(root,folder)
  const call=(options={})=>request(handle,{url,headers,...options})
  const {token,records}=await call()
  assert.ok(token)
  const body={id,revision:records[0].revision,answer:'A'}
  for(const options of [{token:undefined},{token:'wrong'},{ip:'192.168.0.1'},{headers:{}},
    {headers:{...headers,host:'other.test:5173'}},{headers:{...headers,origin:'http://other.test'}},
    {headers:{...headers,origin:undefined}}])
    assert.equal((await call({token,body,...options})).code,403)
  assert.equal((await call({headers:{}})).code,403)
  assert.equal((await call({token,body:{...body,revision:'stale'}})).code,409)
  for(const invalid of [{...body,answer:'C'},{...body,id:'../'},{...body,action:'run'},{...body,answer:[]},{id,answer:'A'}])
    assert.equal((await call({token,body:invalid})).code,400)
  assert.equal(store.get(id).status,'pending')
  const results=await Promise.all([call({token,body}),call({token,body})])
  assert.deepEqual(results.map(r=>r.code).sort(),[200,409])
  assert.equal(store.get(id).answer,'A')
  store.ack(id,ask.asker)
  assert.equal((await call()).records[0].status,'acknowledged')
  const other=store.ask({...ask,kind:'approval',options:undefined})
  const revision=(await call()).records.find(x=>x.id===other.id).revision
  store.resolve(other.id,'reject')
  assert.equal((await call({token,body:{id:other.id,revision,answer:'approve'}})).code,409)
})

function resource(vite,path){
  return new Promise((resolve,reject)=>{
    const req=new IncomingMessage(new Socket())
    req.method='GET'; req.url=path; req.headers={host:'localhost:5173',accept:'*/*'}
    const res=new ServerResponse(req)
    let text=''
    res.write=chunk=>{text+=chunk;return true}
    res.end=chunk=>{if(chunk)text+=chunk;resolve({code:res.statusCode,text});return res}
    vite.middlewares(req,res,err=>reject(err??Error('Missing middleware')))
  })
}

test('Vite blocks direct workspace files while serving shared public data and the OpenUI catalog',async t=>{
  const folder=await temporary(t)
  const work=join(folder,'herdr/data')
  await mkdir(join(work,'inbox/records/demo'),{recursive:true})
  const vite=await createServer({root:scene,cacheDir:join(folder,'cache'),logLevel:'silent',
    server:{hmr:false,ws:false,watch:null,preTransformRequests:false,fs:{allow:[root,folder]}},
    optimizeDeps:{noDiscovery:true,include:[]}})
  t.after(()=>vite.close())
  for(const file of ['workspace.local.json','status.local.json','inbox/records/demo/request.json','.env','private.key']){
    const path=join(work,file)
    await writeFile(path,'{"secret":"private marker"}')
    for(const suffix of ['', '?raw','?import']){
      const {code,text}=await resource(vite,'/@fs/'+path+suffix)
      assert.doesNotMatch(text,/private marker/,file+suffix)
      assert.ok([403,404].includes(code),file+suffix+' returned '+code)
    }
  }
  const publicData=await resource(vite,'/@fs/'+join(root,'herdr/data/state.json'))
  assert.equal(publicData.code,200)
  const {DecisionEvidence}=await vite.ssrLoadModule('/@fs/'+join(root,'packages/decision-ui/src/index.tsx'))
  const evidence={metrics:[{label:'<script>',value:'Good'}],chart:[{label:'Test',value:-11}]}
  const output=renderToStaticMarkup(createElement(DecisionEvidence,{evidence}))
  assert.match(output,/du-metric/)
  assert.match(output,/du-chart/)
  assert.match(output,/&lt;script&gt;/)
  assert.doesNotMatch(output,/<script>/)
  assert.match(output,/<td>-11<\/td>/)
})
