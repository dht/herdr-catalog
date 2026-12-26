import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {fileURLToPath} from 'node:url'
import lines from '../src/pa-lines.json' with {type:'json'}
import {createSpeechRenderer} from '../server/pa-voice.mjs'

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
  const dependencies={home,env,send:async(dir,request)=>{
    assert.equal(dir,root)
    calls.push(request)
    return transport()
  }}
  return {root,script,scratchpad,calls,env,render:createSpeechRenderer(dependencies),
    reopen:()=>createSpeechRenderer(dependencies)}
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
