import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,statSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {speech} from '../server/studio-speech.mjs'

function fixture(t) {
  const base=mkdtempSync(join(tmpdir(),'studio-speech-'))
  const root=join(base,'catalog'),scratch=join(base,'scratchpad')
  mkdirSync(root)
  mkdirSync(scratch)
  t.after(()=>rmSync(base,{recursive:true,force:true}))
  const body={mode:'narration',text:'Good morning.',requestId:randomUUID(),confirmed:true}
  const out=join(scratch,'voice-and-audio-outputs')
  const env={ELEVENLABS_API_KEY:'local-test-double'}
  return {root,body,out,env}
}

function wave() {
  const data=Buffer.alloc(4844)
  data.write('RIFF')
  data.writeUInt32LE(data.length-8,4)
  data.write('WAVEfmt ',8)
  data.writeUInt32LE(16,16)
  data.writeUInt16LE(1,20)
  data.writeUInt16LE(1,22)
  data.writeUInt32LE(24000,24)
  data.writeUInt32LE(48000,28)
  data.writeUInt16LE(2,32)
  data.writeUInt16LE(16,34)
  data.write('data',36)
  data.writeUInt32LE(4800,40)
  data.writeInt16LE(500,60)
  return data
}

test('approval, spoken input, key and safe folders are required before transmission',async t=>{
  const {root,body,out,env}=fixture(t)
  let calls=0
  const send=()=>{calls++; throw Error()}
  for(const change of [{confirmed:false},{text:' '},{text:'a'.repeat(901)},{mode:'tone'},{file:'extra'},
    {text:'Password: test'},{requestId:'bad'},{voiceId:'another'}]){
    await assert.rejects(speech(root,{...body,...change},{env,send}),e=>[400,403].includes(e.code))
  }
  await assert.rejects(speech(root,body,{env:{},send}),{code:503})
  symlinkSync(root,out)
  await assert.rejects(speech(root,body,{env,send}),{code:503})
  assert.equal(calls,0)
})

test('one confirmed request uses only the speech endpoint, saves a verified private WAV and prevents replay',async t=>{
  const {root,body,out,env}=fixture(t)
  const data=wave(),requests=[]
  const send=async (url,opts)=>{
    requests.push({url,method:opts.method,redirect:opts.redirect,payload:JSON.parse(opts.body)})
    return new Response(data,{headers:{'content-type':'audio/wav'}})
  }
  const take=await speech(root,body,{env,send})
  assert.deepEqual(requests,[{
    url:'https://api.elevenlabs.io/v1/text-to-speech/EXAVITQu4vr4xnSDxMaL?output_format=wav_24000',
    method:'POST',redirect:'error',payload:{text:body.text,model_id:'eleven_multilingual_v2',
      voice_settings:{stability:.65,similarity_boost:.75}},
  }])
  assert.equal(take.mime,'audio/wav')
  assert.deepEqual(Buffer.from(take.audio,'base64'),data)
  const saved=join(out,take.filename)
  assert.deepEqual(readFileSync(saved),data)
  assert.equal(statSync(saved).mode&0o077,0)
  await assert.rejects(speech(root,body,{env,send}),{code:409})
  assert.equal(requests.length,1)
  const other=await speech(root,{...body,requestId:randomUUID()},{env,send})
  assert.notEqual(other.filename,take.filename)
  assert.deepEqual(readFileSync(saved),data)
})

test('truncated, silent, unexpected or failed responses never become finished takes or trigger retries',async t=>{
  const {root,body,out,env}=fixture(t)
  for(const response of [
    new Response(wave().subarray(0,100),{headers:{'content-type':'audio/wav'}}),
    new Response(wave().fill(0,44),{headers:{'content-type':'audio/wav'}}),
    new Response(wave(),{headers:{'content-type':'audio/wav','content-length':'9000'}}),
    new Response(wave(),{headers:{'content-type':'image/png'}}), null,
  ]){
    let calls=0
    const send=async()=>{calls++;if (!response) throw Error('private details');return response}
    const approval={...body,requestId:randomUUID()}
    await assert.rejects(speech(root,approval,{env,send}),e=>e.code===502 && !e.message.includes('private details'))
    await assert.rejects(speech(root,approval,{env,send}),{code:409})
    assert.equal(calls,1)
    assert.deepEqual(readdirSync(out),['private'])
  }
})
