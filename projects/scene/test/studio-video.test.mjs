import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {JSDOM} from 'jsdom'
import {video,videoFile} from '../server/studio-video.mjs'

function fixture(t){
  const base=mkdtempSync(join(tmpdir(),'video-test-')),root=join(base,'catalog')
  mkdirSync(root)
  mkdirSync(join(base,'scratchpad'))
  const previous=process.env.BYTEDANCE_API_KEY
  process.env.BYTEDANCE_API_KEY='fake-local-test'
  t.after(()=>{
    if(previous===undefined)delete process.env.BYTEDANCE_API_KEY
    else process.env.BYTEDANCE_API_KEY=previous
    rmSync(base,{recursive:true,force:true})
  })
  const responses=[]
  const fetch=t.mock.method(globalThis,'fetch',async()=>{
    const next=responses.shift()
    if(!next)throw Error('No simulated response')
    return next
  })
  const job={action:'submit',confirmed:true,id:randomUUID(),region:'byteplus',prompt:'A blue boat.'}
  return {root,job,fetch,responses,send:body=>video(root,body),out:join(base,'scratchpad','visual-outputs')}
}

test('only an explicit, valid request reaches the selected Ark region',async t=>{
  const {job,send,fetch,responses}=fixture(t)
  for(const invalid of [{confirmed:false},{confirmed:'true'},{region:'__proto__'},{id:'../../invalid'},
    {region:'https://example.invalid'},{prompt:''},{prompt:' '.repeat(2048)},{prompt:42}]){
    await assert.rejects(send({...job,...invalid}))
  }
  assert.equal(fetch.mock.calls.length,0)
  responses.push(Response.json({id:'simulated-job'}))
  assert.equal((await send({...job,region:'volcengine'})).status,'queued')
  const [url,options]=fetch.mock.calls[0].arguments
  assert.equal(url,'https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks')
  assert.equal(JSON.parse(options.body).model,'doubao-seedance-2-6-flash-261215')
  assert.equal(options.redirect,'error')
  delete process.env.BYTEDANCE_API_KEY
  await assert.rejects(send({...job,id:randomUUID()}),/Ark key/)
  assert.equal(fetch.mock.calls.length,1)
})

test('ambiguous submissions reserve private receipts and never repeat the POST',async t=>{
  const {job,send,fetch,out}=fixture(t)
  assert.equal((await send(job)).status,'unknown')
  await assert.rejects(send(job),/existing/)
  const {items}=await send({action:'recover'})
  assert.equal(items[0].status,'unknown')
  assert.equal((await send({action:'status',id:job.id})).status,'unknown')
  assert.equal(fetch.mock.calls.length,1)
  const file=join(out,'private',readdirSync(join(out,'private'))[0])
  assert.equal(statSync(file).mode&0o077,0)
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(file,'utf8'))).sort(),['created','region'])
})

test('recover and preview a silent clip with a local ID and no credential on storage requests',async t=>{
  const {job,send,root,responses,fetch}=fixture(t)
  const status={action:'status',id:job.id}
  const bytes=Buffer.from('0000ftyp-mp4-moov-vide-mdat')
  responses.push(Response.json({id:'simulated-job'}),Response.json({status:'running'}),
    Response.json({status:'succeeded',content:{video_url:'https://storage.invalid/test'}}),new Response(bytes))
  assert.equal((await send(job)).status,'queued')
  const [url,options]=fetch.mock.calls[0].arguments
  assert.equal(url,'https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks')
  assert.deepEqual(JSON.parse(options.body),{model:'dreamina-seedance-2-6-flash-261215',duration:4,
    resolution:'480p',ratio:'16:9',generate_audio:false,content:[{type:'text',text:job.prompt}]})
  assert.equal(videoFile(root,job.id),undefined)
  assert.equal((await send(status)).status,'running')
  const result=await send(status)
  assert.equal(result.status,'saved')
  assert.deepEqual((await send({action:'recover'})).items,[result])
  assert.equal(videoFile(root,'../../private'),undefined)
  assert.deepEqual(readFileSync(videoFile(root,job.id)),bytes)
  assert.equal(statSync(videoFile(root,job.id)).mode&0o077,0)
  assert.equal(fetch.mock.calls[3].arguments[1].headers,undefined)
  assert.equal(fetch.mock.calls[3].arguments[1].redirect,'error')
  assert.doesNotMatch(JSON.stringify(result),/simulated-job|storage|fake-local-test/)
  assert.deepEqual(await send(status),result)
  assert.equal(fetch.mock.calls.length,4)
})

test('failed downloads are recoverable and reject non-HTTPS or non-silent payloads',async t=>{
  const {job,root,send,responses,fetch}=fixture(t)
  responses.push(Response.json({id:'task-test'}),
    Response.json({status:'succeeded',content:{video_url:'http://storage.invalid/test'}}),
    Response.json({status:'succeeded',content:{video_url:'https://storage.invalid/test'}}),
    new Response('0000ftyp-moov-vide-soun-mdat'))
  await send(job)
  for(let i=0;i<2;i++)await assert.rejects(send({action:'status',id:job.id}),/refresh/)
  assert.equal(videoFile(root,job.id),undefined)
  assert.equal(fetch.mock.calls.filter(call=>call.arguments[1].method==='POST').length,1)
  assert.equal(fetch.mock.calls.length,4)
})

test('the WebKit video editor invalidates changed reviews, remembers each draft and gates every paid action',async t=>{
  const html=readFileSync(new URL('../../../webkit/mods/clay-library/video-tools.html',import.meta.url),'utf8')
  const calls=[]
  let assistant,focused=false
  const dom=new JSDOM(html,{url:'http://127.0.0.1:5186/video#shot',runScripts:'dangerously',beforeParse(window){
    window.appAssistant={register:handler=>assistant=handler,focus:()=>focused=true}
    window.studioRequest=async(service,body)=>{
      calls.push([service,body])
      return body.action==='recover'?{items:[]}:{...body,status:'queued'}
    }
  }})
  t.after(()=>dom.window.close())
  const {window}=dom,get=id=>window.document.getElementById(id)
  await wait(10)
  assert.equal(assistant.context().label,'Single shot prompt')
  get('ask').click()
  assert.equal(focused,true)
  assistant.apply('A ceramic boat.')
  get('region').value='byteplus'
  get('region').dispatchEvent(new window.Event('change'))
  get('review').click()
  assert.equal(get('approval').hidden,false)
  assistant.apply('A new boat.')
  assert.equal(get('approval').hidden,true)
  get('send').click()
  get('review').click()
  get('region').value='volcengine'
  get('send').click()
  assert.deepEqual(calls.map(c=>c[1].action),['recover'])
  window.location.hash='#storyboard'
  await wait(10)
  assert.equal(assistant.context().text,'')
  assistant.apply('Two beats')
  window.location.hash='#shot'
  await wait(10)
  assert.equal(assistant.context().text,'A new boat.')
  get('review').click()
  get('send').click()
  get('send').click()
  await wait(10)
  assert.deepEqual(calls.map(c=>c[1].action),['recover','submit','recover'])
  assert.equal(calls[1][0],'video')
  assert.equal(calls[1][1].confirmed,true)
  assert.equal(calls[1][1].prompt,'A new boat.')
  assert.equal(calls[1][1].region,'volcengine')
})
