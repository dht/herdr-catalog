import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCompanyPA,speechAvailable} from '../src/companyPA.ts'

const voices=[
  {name:'Samantha',lang:'en-US',localService:false},
  {name:'Test',lang:'fr-FR',localService:true,default:true},
  {name:'Test',lang:'en-US',localService:true,default:true},
  {name:'Samantha',lang:'en-US',localService:true},
]

function setup(t){
  t.mock.timers.enable({apis:['setTimeout']})
  t.mock.method(Math,'random',()=>0)
  const spoken=[], captions=[]
  const synth=Object.assign(new EventTarget(),{
    speaking:false, pending:false, paused:false, canceled:0,
    getVoices:()=>voices,
    speak(line){spoken.push(line);this.speaking=true;line.onstart?.()},
    cancel(){this.canceled++;this.speaking=false},
    finish(){this.speaking=false;spoken.at(-1).onend?.()},
  })
  globalThis.window=Object.assign(new EventTarget(),{
    speechSynthesis:synth, SpeechSynthesisUtterance:class{constructor(text){this.text=text}},
  })
  globalThis.document=Object.assign(new EventTarget(),{hidden:false})
  const calls=[]
  const pa=createCompanyPA(text=>captions.push(text),()=>({
    key(){calls.push('key')}, close(){calls.push('close')},
  }))
  t.after(()=>{pa.stop(); delete globalThis.window; delete globalThis.document})
  const hide=hidden=>{
    document.hidden=hidden
    document.dispatchEvent(new Event('visibilitychange'))
  }
  return {pa,synth,spoken,captions,hide,calls,tick:ms=>t.mock.timers.tick(ms)}
}

test('Company PA speaks on request, prefers local English, and spaces out different lines',t=>{
  const {pa,synth,spoken,captions,calls,tick}=setup(t)
  assert.equal(speechAvailable(),true)
  tick(300_000)
  assert.equal(spoken.length,0)
  pa.start()
  pa.start()
  assert.equal(spoken.length,1)
  assert.equal(spoken[0].voice,voices[3])
  assert.equal(spoken[0].text,captions[0])
  assert.ok(spoken[0].text.startsWith('All robots'))
  synth.finish()
  tick(10_000)
  assert.equal(captions.at(-1),'')
  tick(109_999)
  assert.equal(spoken.length,1)
  tick(1)
  assert.equal(spoken.length,2)
  assert.notEqual(spoken[1].text,spoken[0].text)
  pa.stop()
  pa.stop()
  assert.deepEqual(calls,['key','key','close'])
  assert.equal(synth.canceled,1)
  assert.equal(captions.at(-1),'')
  tick(300_000)
  assert.equal(spoken.length,2)
})

test('Company PA suspends while hidden and cleans up page and document subscriptions',t=>{
  const {pa,synth,spoken,captions,tick,hide}=setup(t)
  pa.start()
  hide(true)
  window.dispatchEvent(new Event('pagehide'))
  assert.equal(synth.canceled,1)
  assert.equal(captions.at(-1),'')
  tick(300_000)
  hide(false)
  window.dispatchEvent(new Event('pageshow'))
  tick(119_999)
  assert.equal(spoken.length,1)
  tick(1)
  assert.equal(spoken.length,2)
  window.dispatchEvent(new Event('pagehide'))
  tick(300_000)
  assert.equal(spoken.length,2)
  window.dispatchEvent(new Event('pageshow'))
  tick(120_000)
  assert.equal(spoken.length,3)
  pa.stop()
  const last=captions.length
  hide(true)
  hide(false)
  window.dispatchEvent(new Event('pageshow'))
  tick(300_000)
  assert.equal(captions.length,last)
})

test('Company PA skips shared voice queues and never cancels somebody else’s speech',t=>{
  const {pa,synth,spoken,tick}=setup(t)
  synth.speaking=true
  pa.start()
  assert.equal(spoken.length,0)
  pa.stop()
  assert.equal(synth.canceled,0)
  synth.speaking=false
  pa.start()
  tick(120_000)
  assert.equal(spoken.length,1)
  synth.pending=true
  pa.stop()
  assert.equal(synth.canceled,0)
})

test('Company PA handles late voices, rejects cloud voices and ignores stale voice callbacks',t=>{
  const {pa,synth,spoken,captions,tick}=setup(t)
  synth.getVoices=()=>voices.slice(0,2)
  pa.start()
  assert.equal(spoken.length,0)
  assert.ok(captions.at(-1))
  synth.getVoices=()=>voices
  synth.dispatchEvent(new Event('voiceschanged'))
  assert.equal(spoken.length,1)
  assert.equal(spoken[0].text,captions.at(-1))
  pa.stop()
  synth.getVoices=()=>[]
  pa.start()
  tick(10_000)
  synth.getVoices=()=>voices
  synth.dispatchEvent(new Event('voiceschanged'))
  assert.equal(spoken.length,1)
})

test('Company PA keeps captions when speech is blocked or unavailable',t=>{
  const {pa,synth,captions,tick}=setup(t)
  synth.speak=()=>{throw Error('Speech denied')}
  pa.start()
  assert.ok(captions.at(-1))
  tick(10_000)
  assert.equal(captions.at(-1),'')
  delete window.speechSynthesis
  assert.equal(speechAvailable(),false)
  tick(110_000)
  assert.ok(captions.at(-1))
  pa.stop()
  assert.equal(captions.at(-1),'')
})

test('PA demo speaks once, stops with the utterance, and can replay without enabling announcements',t=>{
  const {pa,synth,spoken,captions,calls,tick}=setup(t)
  let finished=0
  const done=()=>finished++
  pa.demo(done)
  assert.equal(spoken.length,1)
  assert.equal(spoken[0].text,captions.at(-1))
  synth.finish()
  assert.equal(finished,1)
  assert.equal(captions.at(-1),'')
  assert.equal(synth.canceled,0)
  pa.demo(done)
  assert.equal(spoken.length,2)
  assert.notEqual(spoken[1].text,spoken[0].text)
  pa.stopDemo()
  assert.equal(finished,2)
  assert.equal(synth.canceled,1)
  assert.deepEqual(calls,['key','close','key','close'])
  tick(600_000)
  assert.equal(spoken.length,2)
})

test('PA demo captions time out without a local voice and disappear on unmount or hide',t=>{
  const {pa,captions,spoken,tick,hide}=setup(t)
  delete window.speechSynthesis
  let finished=0
  const done=()=>finished++
  pa.demo(done)
  assert.ok(captions.at(-1))
  tick(9000)
  assert.equal(captions.at(-1),'')
  pa.demo(done)
  hide(true)
  assert.equal(captions.at(-1),'')
  hide(false)
  tick(300_000)
  assert.equal(captions.at(-1),'')
  pa.demo(done)
  pa.stop()
  tick(300_000)
  assert.equal(finished,3)
  assert.equal(captions.at(-1),'')
  assert.equal(spoken.length,0)
})

test('PA demo interrupts then restores an already enabled schedule without stale speech callbacks',t=>{
  const {pa,synth,spoken,captions,tick}=setup(t)
  pa.start()
  let finished=0
  pa.demo(()=>finished++)
  assert.equal(synth.canceled,1)
  spoken[0].onend()
  assert.equal(finished,0)
  assert.equal(captions.at(-1),spoken[1].text)
  synth.finish()
  assert.equal(finished,1)
  tick(120_000)
  assert.equal(spoken.length,3)
  pa.demo(()=>finished++)
  pa.stop()
  tick(300_000)
  assert.equal(finished,2)
  assert.equal(spoken.length,4)
})
