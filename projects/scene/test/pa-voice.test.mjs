import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {fileURLToPath} from 'node:url'
import lines from '../src/pa-lines.json' with {type:'json'}
import {createSpeechRenderer,createSpeechStreamer} from '../server/pa-voice.mjs'

const settings={voice:'elevenlabs',voiceId:'EXAVITQu4vr4xnSDxMaL',volume:.4,minSeconds:120}
const audio=Buffer.concat([Buffer.from('ID3'),Buffer.alloc(2200)])
const denied=code=>error=>error.code===code && !error.message.includes('fixture')
function fixture(t,transport=async()=>audio){
  const home=mkdtempSync(join(tmpdir(),'pa-mock-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const root=join(home,'catalog'), scratchpad=join(home,'projects/scratchpad')
  mkdirSync(scratchpad,{recursive:true})
  mkdirSync(join(root,'projects/scene/src'),{recursive:true})
  const script=join(root,'projects/scene/src/pa-lines.json')
  copyFileSync(new URL('../src/pa-lines.json',import.meta.url),script)
  const calls=[],env={ELEVENLABS_API_KEY:'fixture'}
  const dependencies={home,env,send:async(dir,request,onChunk)=>{
    assert.equal(dir,root)
    calls.push(request)
    return transport(onChunk)
  }}
  return {root,script,scratchpad,calls,env,render:createSpeechRenderer(dependencies),
    stream:createSpeechStreamer(dependencies),reopen:()=>createSpeechRenderer(dependencies)}
}

test('speech requires an explicit alternative voice, approved script and valid line index',async t=>{
  const {root,script,render,calls}=fixture(t)
  await assert.rejects(render(root,0,{voice:'mac'}),denied(403))
  for(const index of [-1,0.1,'0',null,'private',lines.length])
    await assert.rejects(render(root,index,settings),denied(400))
  await assert.rejects(render(root,0,{...settings,voiceId:'../other'}),denied(400))
  await assert.rejects(render(root,0,settings,{cacheOnly:true}),denied(404))
  writeFileSync(script,JSON.stringify(['Unapproved script']))
  await assert.rejects(render(root,0,settings),denied(503))
  assert.equal(calls.length,0)
})

test('one demand synthesizes one fixed line and replays it from disk without a key',async t=>{
  const {root,render,reopen,calls,env}=fixture(t)
  const both=await Promise.all([render(root,0,{...settings,text:'ignored'}),render(root,0,settings)])
  assert.deepEqual(both,[audio,audio])
  assert.deepEqual(calls,[{key:'fixture',index:0,text:lines[0],voiceId:settings.voiceId}])
  delete env.ELEVENLABS_API_KEY
  assert.deepEqual(await reopen()(root,0,{...settings,volume:1},{cacheOnly:true}),audio)
  await assert.rejects(render(root,0,{...settings,voiceId:'JBFqnCBsd6RMkjVDRZzb'},{cacheOnly:true}),denied(404))
  assert.equal(calls.length,1)
})

test('environment and owner-only .env files resolve in local priority order',async t=>{
  const {root,render,calls,env,scratchpad}=fixture(t)
  const catalog=join(root,'.env')
  writeFileSync(catalog,'ELEVENLABS_API_KEY=fixture-catalog',{mode:0o600})
  writeFileSync(join(scratchpad,'.env'),'ELEVENLABS_API_KEY=fixture-personal',{mode:0o600})
  await render(root,0,settings)
  delete env.ELEVENLABS_API_KEY
  await render(root,1,settings)
  chmodSync(catalog,0o644)
  await render(root,2,settings)
  assert.deepEqual(calls.map(c=>c.key),['fixture','fixture-catalog','fixture-personal'])
  chmodSync(join(scratchpad,'.env'),0o644)
  await assert.rejects(render(root,3,settings),denied(503))
  assert.equal(calls.length,3)
})

test('distinct jobs cannot overlap and a failed call cannot be charged twice',async t=>{
  const pending=Promise.withResolvers()
  const {root,render,calls,reopen}=fixture(t,()=>pending.promise)
  const first=render(root,0,settings)
  await assert.rejects(reopen()(root,1,settings),denied(429))
  pending.reject(Error('fixture failure details'))
  await assert.rejects(first,denied(502))
  await assert.rejects(reopen()(root,0,settings),denied(429))
  assert.equal(calls.length,1)
})

test('rolling request budget is shared across voices, including unusable responses',async t=>{
  const {root,render,calls,reopen}=fixture(t,async()=>Buffer.from('fixture provider error'))
  for(let i=0;i<10;i++)await assert.rejects(render(root,i,settings),denied(502))
  await assert.rejects(reopen()(root,0,{...settings,voiceId:'JBFqnCBsd6RMkjVDRZzb'}),denied(429))
  assert.equal(calls.length,10)
})

test('isolated Python transport builds only a speech POST, rejects redirects and reads no unapproved text',()=>{
  const program=`
import json, runpy, sys
from unittest.mock import patch
from urllib.request import ProxyHandler
module=runpy.run_path(sys.argv[1])
convert=module['convert']
line=json.loads(module['LINES'].read_text())[0]
voice='EXAVITQu4vr4xnSDxMaL'
calls=[]
class Blocked(Exception): pass
class MockOpener:
    def open(self,request,timeout):
        calls.append(request)
        raise Blocked()
def opener(proxy,redirect):
    assert isinstance(proxy,ProxyHandler) and not proxy.proxies
    assert redirect.redirect_request() is None
    return MockOpener()
with patch.dict(convert.__globals__,{'build_opener':opener}):
    for text in [line,'unapproved']:
        try: convert(dict(text=text,index=0,key='fixture',voiceId=voice))
        except (ValueError,Blocked): pass
assert len(calls)==1
req=calls[0]
assert req.get_method()=='POST'
assert req.full_url=='https://api.elevenlabs.io/v1/text-to-speech/'+voice+'?output_format=mp3_44100_128'
body=json.loads(req.data)
assert set(body)=={'model_id','language_code','text','voice_settings'}
assert body['model_id']=='eleven_v4' and body['language_code']=='en'
assert body['text'].endswith(line) and 'fixture' not in str(body)
`
  execFileSync('/usr/bin/python3',['-I','-B','-c',program,fileURLToPath(new URL('../server/pa-voice.py',import.meta.url))],{env:{}})
})

const publicLine='Charging stations are now open.'
test('queued announcements require plain public text, a callback and explicit generation consent',async t=>{
  const {root,stream,calls}=fixture(t)
  const onChunk=()=>assert.fail('unexpected audio')
  const paid={cacheOnly:false,onChunk}
  for(const text of [null,undefined,'','123','Test\nagain','[sigh]','<break>','x'.repeat(24),
    'Visit https://example.com','Hello '.repeat(31),'robot@example.org']){
    await assert.rejects(stream(root,text,settings,paid),denied(400))
  }
  await assert.rejects(stream(root,publicLine,{voice:'mac'},paid),denied(403))
  await assert.rejects(stream(root,publicLine,settings,{cacheOnly:false}),denied(400))
  await assert.rejects(stream(root,publicLine,settings,{cacheOnly:'false',onChunk}),denied(400))
  await assert.rejects(stream(root,publicLine,settings,{onChunk}),denied(404))
  assert.deepEqual(calls,[])
})

test('a live listener hears early bytes and repeated clips share one stream and one private cache',async t=>{
  const gate=Promise.withResolvers(), first=Promise.withResolvers()
  const {root,stream,calls,env,render}=fixture(t,async publish=>{
    publish(audio.subarray(0,512))
    await gate.promise
    publish(audio.subarray(512))
    return audio
  })
  const heard=[],waiting=[],replay=[]
  const job=stream(root,lines[0],settings,{cacheOnly:false,onChunk:chunk=>{
    heard.push(chunk)
    first.resolve()
  }})
  const duplicate=stream(root,lines[0],settings,{cacheOnly:false,onChunk:chunk=>waiting.push(chunk)})
  await first.promise
  assert.deepEqual(heard,[audio.subarray(0,512)])
  await assert.rejects(render(root,0,settings),denied(429))
  gate.resolve()
  await Promise.all([job,duplicate])
  assert.deepEqual(Buffer.concat(heard),audio)
  assert.deepEqual(Buffer.concat(waiting),audio)
  delete env.ELEVENLABS_API_KEY
  await stream(root,lines[0],settings,{onChunk:chunk=>replay.push(chunk)})
  assert.deepEqual(Buffer.concat(replay),audio)
  await assert.rejects(render(root,0,settings,{cacheOnly:true}),denied(404))
  await assert.rejects(stream(root,lines[0],{...settings,voiceId:'JBFqnCBsd6RMkjVDRZzb'},{onChunk:()=>{}}),denied(404))
  assert.deepEqual(calls,[{key:'fixture',model:'eleven_flash_v2_5',voiceId:settings.voiceId,text:lines[0]}])
})

test('a provider interruption never caches a partial clip or retries it',async t=>{
  const {root,stream,calls}=fixture(t,async publish=>{
    publish(audio.subarray(0,512))
    throw Error('fixture')
  })
  const chunks=[]
  const options={cacheOnly:false,onChunk:chunk=>chunks.push(chunk)}
  await assert.rejects(stream(root,publicLine,settings,options),denied(502))
  await assert.rejects(stream(root,publicLine,settings,{...options,cacheOnly:true}),denied(404))
  await assert.rejects(stream(root,publicLine,settings,options),denied(429))
  assert.equal(calls.length,1)
  assert.deepEqual(chunks,[audio.subarray(0,512)])
})

test('listener disconnect does not lose an already paid clip',async t=>{
  const {root,stream,calls}=fixture(t,async publish=>{publish(audio);return audio})
  await assert.rejects(stream(root,publicLine,settings,{
    cacheOnly:false,onChunk:async()=>{throw Error('fixture')}
  }),denied(502))
  const output=[]
  await stream(root,publicLine,settings,{onChunk:b=>output.push(b)})
  assert.equal(calls.length,1)
  assert.deepEqual(output,[audio])
})

test('Python streams only HTTP Flash MP3 speech, flushing bytes before the response finishes',()=>{
  const program=`
import json, runpy, sys
from email.message import Message
from unittest.mock import patch
module=runpy.run_path(sys.argv[1])
convert=module['convert']
data=dict(text='Robots, take a break.',key='fixture',voiceId='EXAVITQu4vr4xnSDxMaL',model='eleven_flash_v2_5')
calls=[]
events=[]
chunks=[b'I', b'D3'+bytes(1022),bytes(1024), b'']
class Output:
    def write(self,chunk): events.append(('output',len(chunk)))
    def flush(self): events.append('flush')
class Response:
    status=200
    headers=Message()
    headers['Content-Type']='audio/mpeg'
    def __enter__(self): return self
    def __exit__(self,*args): pass
    def read1(self,size):
        events.append('read')
        return chunks.pop(0)
class Opener:
    def open(self,req,timeout):
        calls.append(req)
        return Response()
def opener(*args): return Opener()
with patch.dict(convert.__globals__,dict(build_opener=opener,verify_audio=lambda b: events.append(('decode',len(b))))):
    for invalid in [dict(model='other'),dict(text='[test]'),dict(text='A'*24),dict(index=0)]:
        try: convert({**data,**invalid},Output())
        except ValueError: pass
    assert convert(data, Output())==b''
assert len(calls)==1
req=calls[0]
assert req.full_url=='https://api.elevenlabs.io/v1/text-to-speech/'+data['voiceId']+'/stream?output_format=mp3_44100_128'
assert req.get_method()=='POST'
assert json.loads(req.data)==dict(text=data['text'],language_code='en',model_id=data['model'],voice_settings=dict(stability=1,similarity_boost=0.45))
assert events==['read','read',('output',1025),'flush','read',('output',1024),'flush','read',('decode',2049)]
`
  execFileSync('/usr/bin/python3',['-I','-B','-c',program,fileURLToPath(new URL('../server/pa-voice.py',import.meta.url))],{env:{}})
})
