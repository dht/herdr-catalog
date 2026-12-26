import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCompanyPA,speechAvailable} from '../src/companyPA.ts'

const voices=[
  {name:'Samantha',lang:'en-US',localService:false},
  {name:'Test',lang:'fr-FR',localService:true,default:true},
  {name:'Test',lang:'en-US',localService:true,default:true},
  {name:'Samantha',lang:'en-US',localService:true},
]

function setup(t,options){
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
  }),options)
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

const drain=()=>new Promise(resolve=>setImmediate(resolve))
const voiceId='12345678901234567890'
const miss={ok:false,status:404}
const hit={ok:true,status:200,arrayBuffer:async()=>new ArrayBuffer(32)}

function cloud(t,{reply=()=>hit,approve=()=>true,playStream}={}){
  const requests=[],prompts=[],played=[]
  const state=setup(t,{
    token:'session',playStream,
    pa:{voice:'elevenlabs',voiceId,volume:.31,minSeconds:18,maxSeconds:24},
    confirm(line,signal,queued){prompts.push({line,signal,queued});return approve()},
  })
  window.fetch=async(path,init)=>{
    const body=JSON.parse(init.body)
    requests.push({path,init,body})
    return reply(body)
  }
  window.AudioContext=class {
    state='suspended'
    async resume(){this.state='running'}
    async close(){this.state='closed'}
    async decodeAudioData(){return {duration:5}}
    createGain(){return {gain:{},connect(){},disconnect(){}}}
    createBufferSource(){
      return {
        context:this,
        connect(node){this.node=node},disconnect(){},
        start(){played.push(this)},stop(){this.stopped=true},
      }
    }
  }
  return {...state,requests,prompts,played}
}

test('Scheduled ElevenLabs speech reads saved clips only, with captions for misses',async t=>{
  const {pa,requests,prompts,captions,played,spoken,tick}=cloud(t,{reply:()=>miss})
  assert.equal(requests.length,0)
  pa.start()
  await drain()
  const {path,init,body}=requests[0]
  assert.equal(path,'/api/company/pa')
  assert.equal(init.method,'POST')
  assert.equal(init.redirect,'error')
  assert.deepEqual(init.headers,{'content-type':'application/json','x-clay-token':'session','x-clay-company':'1'})
  assert.deepEqual(body,{index:0,voiceId,cacheOnly:true})
  assert.match(captions.at(-1),/^All robots/)
  tick(9000)
  assert.equal(captions.at(-1),'')
  tick(8999)
  assert.equal(requests.length,1)
  tick(1)
  await drain()
  assert.deepEqual(requests[1].body,{index:1,voiceId,cacheOnly:true})
  assert.equal(requests.length,2)
  assert.deepEqual([prompts,played,spoken],[[],[],[]])
})

test('ElevenLabs demo confirms the exact line once on a miss and plays at the configured volume',async t=>{
  const {pa,requests,prompts,captions,played,spoken,calls,tick}=cloud(t,{reply:body=>body.cacheOnly?miss:hit})
  let done=0
  pa.demo(()=>done++)
  await drain()
  assert.equal(prompts.length,1)
  assert.equal(prompts[0].line,captions.at(-1))
  assert.deepEqual(requests.map(r=>r.body),[{index:0,voiceId,cacheOnly:true},{index:0,voiceId,cacheOnly:false}])
  assert.equal(played.length,1)
  assert.equal(played[0].node.gain.value,.31)
  assert.equal(spoken.length,0)
  played[0].onended()
  assert.equal(done,1)
  assert.equal(played[0].context.state,'closed')
  assert.equal(captions.at(-1),'')
  assert.deepEqual(calls,['key','close'])
  tick(600_000)
  assert.equal(requests.length,2)
})

test('A saved demo skips confirmation and hiding the scene stops and closes playback',async t=>{
  const {pa,requests,prompts,captions,played,hide}=cloud(t)
  let done=0
  pa.demo(()=>done++)
  await drain()
  assert.equal(requests.length,1)
  assert.equal(requests[0].body.cacheOnly,true)
  assert.deepEqual(prompts,[])
  assert.equal(played.length,1)
  hide(true)
  assert.equal(requests[0].init.signal.aborted,true)
  assert.equal(played[0].stopped,true)
  assert.equal(played[0].context.state,'closed')
  assert.equal(captions.at(-1),'')
  assert.equal(done,1)
})

test('Declined or stale approval never produces a paid request',async t=>{
  let resolve
  const {pa,requests,prompts,played,hide}=cloud(t,{reply:()=>miss,approve:()=>new Promise(r=>{resolve=r})})
  let done=0
  pa.demo(()=>done++)
  await drain()
  resolve(false)
  await drain()
  assert.equal(done,1)
  pa.demo(()=>done++)
  await drain()
  hide(true)
  assert.equal(prompts[1].signal.aborted,true)
  resolve(true)
  await drain()
  assert.equal(done,2)
  assert.deepEqual(requests.map(r=>r.body.cacheOnly),[true,true])
  assert.equal(played.length,0)
})

test('Stopping a pending request discards its late response and no other HTTP error prompts',async t=>{
  let resolve
  const {pa,requests,prompts,played,captions,tick}=cloud(t,{reply:()=>new Promise(r=>{resolve=r})})
  pa.demo(()=>{})
  await drain()
  pa.stop()
  assert.ok(requests[0].init.signal.aborted)
  resolve(hit)
  await drain()
  assert.equal(captions.at(-1),'')
  pa.demo(()=>{})
  await drain()
  resolve({ok:false,status:503})
  await drain()
  assert.match(captions.at(-1),/^Speech unavailable/)
  tick(9000)
  assert.equal(captions.at(-1),'')
  assert.equal(requests.length,2)
  assert.deepEqual([prompts,played],[[],[]])
})

const message={id:'00000000-0000-4000-a000-000000000001',text:'Robots reporting for maintenance.'}
const claimReply={ok:true,json:async()=>({message})}
const success={action:'played',id:message.id}
const dismissed={action:'dismiss',id:message.id}
const release={action:'release',id:message.id}
const read={action:'stream',id:message.id,voiceId,cacheOnly:true}

function localQueue(t,options={},reply=()=>claimReply){
  const state=setup(t,{token:'session',...options})
  const requests=[]
  window.fetch=async(path,init)=>{
    const body=JSON.parse(init.body)
    requests.push({path,init,body})
    return reply(body)
  }
  return {...state,requests}
}

test('queue polls only for an armed, visible, available speaker and acknowledges after local playback',async t=>{
  let busy=false
  const {pa,synth,spoken,captions,hide,tick,requests}=localQueue(t,{busy:()=>busy})
  tick(6000)
  pa.demo(()=>{})
  tick(3000)
  synth.finish()
  pa.start()
  tick(3000)
  synth.finish()
  busy=true
  tick(3000)
  busy=false
  synth.speaking=true
  tick(3000)
  synth.speaking=false
  hide(true)
  tick(30_000)
  hide(false)
  tick(2999)
  assert.equal(requests.length,0)
  tick(1)
  await drain()
  const {path,init,body}=requests[0]
  assert.equal(path,'/api/company/pa/queue')
  assert.equal(init.method,'POST')
  assert.equal(init.redirect,'error')
  assert.equal(init.cache,'no-store')
  assert.deepEqual(init.headers,{'content-type':'application/json','x-clay-token':'session','x-clay-company':'1'})
  assert.deepEqual(body,{action:'claim'})
  assert.equal(spoken.at(-1).text,message.text)
  assert.equal(spoken.at(-1).voice,voices[3])
  assert.equal(captions.at(-1),message.text)
  tick(12_000)
  assert.equal(requests.length,1)
  synth.finish()
  await drain()
  assert.deepEqual(requests[1].body,success)
  assert.equal(captions.at(-1),'')
  pa.stop()
  tick(60_000)
  assert.equal(requests.length,2)
})

test('hidden, muted, failed or expired local playback leaves the claim unacknowledged',async t=>{
  const {pa,synth,spoken,hide,tick,requests}=localQueue(t)
  pa.start()
  synth.finish()
  tick(3000)
  await drain()
  hide(true)
  spoken.at(-1).onend()
  hide(false)
  tick(3000)
  await drain()
  synth.speaking=false
  spoken.at(-1).onerror()
  await drain()
  tick(3000)
  await drain()
  tick(80_000)
  await drain()
  tick(3000)
  await drain()
  pa.stop()
  spoken.at(-1).onend()
  await drain()
  assert.deepEqual(requests.map(r=>r.body),[{action:'claim'},{action:'claim'},release,{action:'claim'},{action:'claim'}])
  assert.ok(requests.every(r=>r.init.signal.aborted))
})

test('an empty queue retries, a late claim cannot interrupt a demo, and a demo restores polling',async t=>{
  let resolve, empty=true
  const {pa,synth,spoken,requests,tick}=localQueue(t,{},()=>empty?
    {ok:true,json:async()=>({message:null})}:new Promise(r=>{resolve=r}))
  pa.start()
  synth.finish()
  tick(3000)
  await drain()
  assert.equal(spoken.length,1)
  empty=false
  tick(3000)
  pa.demo(()=>{})
  resolve(claimReply)
  await drain()
  assert.ok(requests[1].init.signal.aborted)
  assert.notEqual(spoken.at(-1).text,message.text)
  tick(6000)
  assert.equal(requests.length,2)
  synth.finish()
  tick(3000)
  assert.equal(requests.length,3)
  resolve(claimReply)
  await drain()
  assert.equal(spoken.at(-1).text,message.text)
})

test('a zero-volume or captions-only speaker leaves the next claim available',t=>{
  const {pa,tick,requests}=localQueue(t,{pa:{voice:'mac',volume:0}})
  pa.start()
  tick(3000)
  pa.stop()
  delete window.speechSynthesis
  const other=createCompanyPA(()=>{},undefined,{token:'session'})
  other.start()
  tick(3000)
  other.stop()
  assert.deepEqual(requests,[])
})

async function streamingQueue(t,{cached=hit,approve,play=async()=>{}}={}){
  const streams=[]
  const state=cloud(t,{
    approve,
    reply:body=>body.action==='claim'?claimReply:body.action==='stream'&&body.cacheOnly?cached:hit,
    playStream(...args){streams.push(args);return play(...args)},
  })
  state.pa.start()
  await drain()
  state.played[0].onended()
  state.tick(3000)
  await drain()
  return {...state,streams,actions:()=>state.requests.slice(1).map(r=>r.body)}
}

test('queued cached speech streams once at the selected volume and only acknowledges on completion',async t=>{
  let done
  const {streams,prompts,actions,captions}=await streamingQueue(t,{play:()=>new Promise(r=>{done=r})})
  assert.deepEqual(prompts,[])
  assert.equal(streams.length,1)
  const [response,context,volume,signal]=streams[0]
  assert.equal(response,hit)
  assert.equal(context.state,'running')
  assert.equal(volume,.31)
  assert.equal(signal.aborted,false)
  assert.equal(captions.at(-1),message.text)
  assert.deepEqual(actions(),[{action:'claim'},read])
  done()
  await drain()
  assert.deepEqual(actions(),[{action:'claim'},read,success])
})

test('a cache miss requires approval of the exact queued line before one generation request',async t=>{
  let answer
  const {actions,prompts,streams,tick}=await streamingQueue(t,{cached:miss,approve:()=>new Promise(r=>{answer=r})})
  assert.equal(prompts[0].line,message.text)
  assert.equal(prompts[0].queued,true)
  tick(30_000)
  assert.deepEqual(actions(),[{action:'claim'},read])
  answer(true)
  await drain()
  assert.deepEqual(actions(),[{action:'claim'},read,{...read,cacheOnly:false},success])
  assert.equal(streams.length,1)
})

test('explicit dismissal skips generation and playback, while hiding cancels consent without dismissal',async t=>{
  let answer
  const {actions,streams,prompts,tick,hide}=await streamingQueue(t,{cached:miss,approve:()=>new Promise(r=>{answer=r})})
  answer(false)
  await drain()
  assert.deepEqual(actions(),[{action:'claim'},read,dismissed])
  tick(3000)
  await drain()
  hide(true)
  answer(true)
  await drain()
  assert.ok(prompts[1].signal.aborted)
  assert.deepEqual(actions(),[{action:'claim'},read,dismissed,{action:'claim'},read])
  assert.deepEqual(streams,[])
})

test('hiding during a stream aborts audio and ignores late completion',async t=>{
  let done
  const {actions,hide,streams,captions}=await streamingQueue(t,{play:()=>new Promise(r=>{done=r})})
  hide(true)
  assert.ok(streams[0][3].aborted)
  done()
  await drain()
  assert.deepEqual(actions(),[{action:'claim'},read])
  assert.equal(captions.at(-1),'')
})

test('a stream server error cannot trigger payment or acknowledgment',async t=>{
  const {actions,prompts,streams}=await streamingQueue(t,{cached:{ok:false,status:503}})
  assert.deepEqual(actions(),[{action:'claim'},read,release])
  assert.deepEqual([prompts,streams],[[],[]])
})

test('an uncached ambient caption does not hold up a cached queued message',async t=>{
  const streamed=[]
  const {pa,tick,requests,prompts}=cloud(t,{
    reply:body=>body.action==='claim'?claimReply:body.action==='stream'?hit:miss,
    playStream:async clip=>streamed.push(clip),
  })
  pa.start()
  await drain()
  tick(3000)
  await drain()
  assert.deepEqual(requests.slice(1).map(r=>r.body),[{action:'claim'},read,success])
  assert.deepEqual(streamed,[hit])
  assert.deepEqual(prompts,[])
})

test('a rejected audio stream releases its claim and never records playback',async t=>{
  const {actions,streams}=await streamingQueue(t,{play:async()=>{throw Error('Decoder failed')}})
  assert.equal(streams.length,1)
  assert.deepEqual(actions(),[{action:'claim'},read,release])
})

test('speech end without start cannot mark a queued line played',async t=>{
  const {pa,synth,tick,requests}=localQueue(t)
  pa.start()
  synth.finish()
  synth.speak=line=>line.onend()
  tick(3000)
  await drain()
  assert.deepEqual(requests.map(r=>r.body),[{action:'claim'},release])
})
