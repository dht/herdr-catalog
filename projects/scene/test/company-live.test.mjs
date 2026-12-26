import {test} from 'node:test'
import assert from 'node:assert/strict'
import {followCompany,replayWindow} from '../src/companyLive.ts'

test('only complete refresh messages wake the dashboard, including split chunks',async t=>{
  const encoder=new TextEncoder()
  const controller=new AbortController()
  let calls=0
  t.mock.method(globalThis,'fetch',async(path,opts)=>{
    assert.equal(path,'/api/company/events')
    assert.equal(opts.headers['x-clay-token'],'test')
    assert.equal(opts.signal,controller.signal)
    const parts=[': keepalive\n\n','data: ref','resh\n','\n','data: ignore\n\n','data: refresh\r\n\r\n']
    return new Response(new ReadableStream({start(stream){
      for(const piece of parts)stream.enqueue(encoder.encode(piece))
      stream.close()
    }}),{headers:{'Content-Type':'text/event-stream'}})
  })
  await followCompany('test',controller.signal,()=>calls++)
  assert.equal(calls,2)
})

test('night replay uses the preceding roster and ignores daytime changes',()=>{
  const at=hour=>new Date(2026,11,26,hour).getTime()
  const frames=[-6,-1,3,8,9].map((h,i)=>({revision:i+1,at:at(h)}))
  const night=replayWindow(frames,true,at(23))
  assert.deepEqual(night.map(f=>f.revision),[1,2,3])
  assert.equal(night[0].at,at(-2))
  assert.equal(frames[0].at,at(-6))
  assert.deepEqual(replayWindow(frames.slice(3),true,at(23)),[])
  assert.deepEqual(replayWindow(frames,false,at(23)).map(f=>f.revision),[2,3,4,5])
})
