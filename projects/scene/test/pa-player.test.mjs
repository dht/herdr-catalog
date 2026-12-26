import assert from 'node:assert/strict'
import test from 'node:test'
import {playStream} from '../src/paPlayer.ts'

const tick=()=>new Promise(resolve=>setImmediate(resolve))
function setup(t){
  globalThis.window={}
  t.after(()=>{delete globalThis.window})
  const controller=new AbortController()
  const {signal}=controller
  const decoded=[],sources=[]
  const context={
    async decodeAudioData(data){decoded.push([...new Uint8Array(data)]);return {length:data.byteLength}},
    createGain(){return {gain:{},connect(){},disconnect(){}}},
    createBufferSource(){
      return {
        start(){sources.push(this)},connect(node){this.gain=node.gain},
        stop(){this.stopped=true},disconnect(){this.disconnected=true},
      }
    },
  }
  return {controller,signal,decoded,sources,context}
}

function media(t,{blocked=false}={}){
  const state=setup(t)
  const appended=[]
  let source,player,revoked=false
  t.mock.method(URL,'createObjectURL',()=> 'blob:pa-test')
  t.mock.method(URL,'revokeObjectURL',()=>{revoked=true})
  window.MediaSource=class extends EventTarget {
    static isTypeSupported(type){return type==='audio/mpeg'}
    constructor(){super();source=this}
    addSourceBuffer(){
      const buffer=new EventTarget()
      buffer.appendBuffer=chunk=>{
        appended.push([...chunk])
        player.dispatchEvent(new Event('playing'))
        queueMicrotask(()=>buffer.dispatchEvent(new Event('updateend')))
      }
      return buffer
    }
    endOfStream(){player.dispatchEvent(new Event('ended'))}
  }
  window.Audio=class extends EventTarget {
    constructor(){super();player=this}
    async play(){
      if(blocked)throw Error('Playback denied')
      source.dispatchEvent(new Event('sourceopen'))
    }
    pause(){this.paused=true}
    removeAttribute(){}
    load(){}
  }
  return {...state,appended,player:()=>player,revoked:()=>revoked}
}

test('MediaSource plays early bytes and waits for the last chunk before releasing the URL',async t=>{
  const {signal,context,decoded,appended,player,revoked}=media(t)
  let input,done=false
  const response=new Response(new ReadableStream({start(c){input=c}}))
  const job=playStream(response,context,.52,signal).then(()=>{done=true})
  input.enqueue(Uint8Array.of(1,2))
  await tick()
  assert.deepEqual(appended,[[1,2]])
  assert.equal(done,false)
  assert.equal(player().volume,.52)
  input.enqueue(Uint8Array.of(3))
  input.close()
  await job
  assert.deepEqual(appended,[[1,2],[3]])
  assert.deepEqual(decoded,[])
  assert.equal(player().paused,true)
  assert.equal(revoked(),true)
})

test('blocked media playback falls back to Web Audio with the same response and volume',async t=>{
  const {signal,context,decoded,sources,revoked}=media(t,{blocked:true})
  const job=playStream(new Response(Uint8Array.of(5,6,7)),context,.38,signal)
  await tick()
  assert.equal(revoked(),true)
  assert.deepEqual(decoded,[[5,6,7]])
  assert.equal(sources[0].gain.value,.38)
  sources[0].onended()
  await job
  assert.equal(sources[0].disconnected,true)
})

test('interrupted media playback cleans up without repeating a partial line',async t=>{
  const {signal,context,controller,decoded,player,revoked}=media(t)
  const response=new Response(new ReadableStream({start(c){c.enqueue(Uint8Array.of(1))}}))
  const job=playStream(response,context,.3,signal)
  await tick()
  controller.abort()
  await assert.rejects(job,{name:'AbortError'})
  assert.equal(player().paused,true)
  assert.equal(revoked(),true)
  assert.deepEqual(decoded,[])
})

test('without MediaSource, stopping disconnects the buffered source and never restarts',async t=>{
  const {signal,context,controller,sources}=setup(t)
  const job=playStream(new Response('demo'),context,.2,signal)
  await tick()
  controller.abort()
  await assert.rejects(job,{name:'AbortError'})
  assert.equal(sources[0].stopped,true)
  assert.equal(sources[0].disconnected,true)
  await assert.rejects(playStream(new Response('demo'),context,.2,signal),{name:'AbortError'})
  assert.equal(sources.length,1)
})

test('a media failure after playback begins does not replay the buffered copy',async t=>{
  const {signal,context,decoded,player,revoked}=media(t)
  const response=new Response(new ReadableStream({start(c){c.enqueue(Uint8Array.of(1))}}))
  const job=playStream(response,context,.2,signal)
  await tick()
  player().dispatchEvent(new Event('error'))
  await assert.rejects(job,/Unable to stream/)
  assert.equal(player().paused,true)
  assert.equal(revoked(),true)
  assert.deepEqual(decoded,[])
})

test('an empty speech stream cannot be reported as completed playback',async t=>{
  const {signal,context,sources,decoded}=media(t)
  await assert.rejects(playStream(new Response(new Uint8Array()),context,.3,signal),/Empty announcement/)
  assert.deepEqual(sources,[])
  assert.deepEqual(decoded,[])
})

test('an early end before the final chunk rejects partial playback',async t=>{
  const {signal,context,player,decoded}=media(t)
  const response=new Response(new ReadableStream({start(c){c.enqueue(Uint8Array.of(1))}}))
  const job=playStream(response,context,.2,signal)
  await tick()
  player().dispatchEvent(new Event('ended'))
  await assert.rejects(job,/Unable to stream/)
  assert.deepEqual(decoded,[])
})
