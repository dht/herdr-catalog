import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {test} from 'node:test'

const require = createRequire(new URL('../projects/scene/package.json',import.meta.url))
const {JSDOM} = require('jsdom')
const file = new URL('../webkit/mods/clay-library/audio-tools.html',import.meta.url)
const html = readFileSync(file,'utf8')
function open(t,mode,voices=[],configure=()=>{}) {
  const spoken=[], plays=[], downloads=[], errors=[]
  let voiceListener
  const dom = new JSDOM(html,{
    url:file.href+'#'+mode,runScripts:'dangerously',pretendToBeVisual:true,
    beforeParse(w){
      configure(w)
      w.addEventListener('error',e=>errors.push(e.error))
      w.speechSynthesis={
        getVoices:()=>voices,addEventListener:(_,fn)=>{voiceListener=fn},
        cancel(){},speak:item=>spoken.push(item),
      }
      w.SpeechSynthesisUtterance=class {constructor(text){this.text=text}}
      w.AudioContext=class {
        currentTime=0
        resume(){return Promise.resolve()}
        createBuffer(channels,size,sampleRate){
          const buffer={duration:size/sampleRate,copyToChannel:v=>buffer.data=v}
          return buffer
        }
        createBufferSource(){
          return {connect(){},start(){plays.push(this.buffer.data)},stop(){}}
        }
      }
      w.URL.createObjectURL=blob=>{downloads.push(blob);return 'blob:fixture'}
      w.HTMLAnchorElement.prototype.click=function(){downloads.at(-1).filename=this.download}
    },
  })
  t.after(()=>{dom.window.close();assert.deepEqual(errors,[])})
  const get=id=>dom.window.document.getElementById(id)
  const edit=(id,value)=>{get(id).value=value;get(id).dispatchEvent(new dom.window.Event('input'))}
  return {get,edit,spoken,plays,downloads,voicesChanged:()=>voiceListener(),window:dom.window}
}

for (const mode of ['tone','noise']) test(mode+' preview and WAV use the same finite mono samples',async t=>{
  const {get,window:w,plays,downloads,edit}=open(t,mode)
  assert.equal(get('choice').value,mode==='tone'?'Sine':'Soft')
  edit('duration','0.3')
  await get('play').onclick()
  const samples=plays[0]
  assert.equal(samples.length,13230)
  assert.ok(samples.some(n=>Math.abs(n)>.01))
  assert.ok(samples.every(n=>Number.isFinite(n)&&Math.abs(n)<=1))
  assert.equal(Math.abs(samples[0])+Math.abs(samples.at(-1)),0)
  get('export').click()
  assert.equal(downloads.length,1)
  assert.equal(downloads[0].type,'audio/wav')
  assert.ok(downloads[0].filename.startsWith('clay-'+mode+'-'))
  const reader=new w.FileReader()
  const wav=await new Promise((resolve,reject)=>{
    reader.onload=()=>resolve(Buffer.from(reader.result))
    reader.onerror=reject
    reader.readAsArrayBuffer(downloads[0])
  })
  assert.equal(wav.subarray(0,4).toString(),'RIFF')
  assert.equal(wav.subarray(8,12).toString(),'WAVE')
  assert.equal(wav.readUInt16LE(22),1)
  assert.equal(wav.readUInt32LE(24),44100)
  assert.equal(wav.readUInt16LE(34),16)
  assert.equal(wav.readUInt32LE(40),samples.length*2)
  assert.equal(wav.length,44+samples.length*2)
  for(let i=0;i<samples.length;i++)assert.equal(wav.readInt16LE(44+i*2),Math.round(samples[i]*32767)||0)
  edit('volume','0')
  await get('play').onclick()
  assert.ok(plays[1].every(n=>n===0))
})

for(const mode of ['narration','announcement'])test(mode+' refuses network voices and waits for a local voice',t=>{
  const voices=[{name:'Online',voiceURI:'remote',lang:'en',localService:false,default:true}]
  const {get,edit,voicesChanged,spoken,downloads}=open(t,mode,voices)
  assert.ok(get('play').disabled)
  assert.ok(get('export').hidden)
  get('play').click()
  assert.equal(spoken.length,0)
  const local={name:'Offline',voiceURI:'local',lang:'en',localService:true}
  voices.push(local)
  voicesChanged()
  assert.equal(get('choice').options.length,1)
  assert.equal(get('choice').value,'local')
  assert.equal(get('speed').valueAsNumber,mode==='narration' ? .95 : 1.1)
  edit('script','Sample script.')
  edit('speed',1.5)
  edit('pitch',1.1)
  get('play').click()
  assert.equal(spoken.length,1)
  assert.equal(spoken[0].voice,local)
  assert.equal(spoken[0].text,'Sample script.')
  assert.equal(spoken[0].rate,1.5)
  assert.equal(spoken[0].pitch,1.1)
  spoken[0].onend()
  get('export').click()
  assert.equal(downloads.length,0)
  get('reset').click()
  assert.equal(get('script').value,'Sample script.')
  edit('script','   ')
  assert.ok(get('play').disabled)
})

for (const mode of ['tone','noise']) test(mode+' assistant targets, undo, presets and visible waveform playback',async t=>{
  let assistant, focused=0, callback
  const {get,edit,window:w,plays,downloads}=open(t,mode,[],w=>{
    w.appAssistant={register:api=>{assistant=api},focus:()=>focused++}
    w.requestAnimationFrame=fn=>{callback=fn}
    Object.defineProperties(w.HTMLCanvasElement.prototype,{
      clientWidth:{get:()=>300},clientHeight:{get:()=>150},
      getContext:{value:()=>({setTransform(){},clearRect(){},fillRect(){}})},
    })
  })
  const initial=assistant.context()
  const original=JSON.parse(initial.text)
  assert.match(initial.label,/semitones/)
  assert.ok(initial.label.length<800)
  assert.ok(get('undo').disabled)
  get('presets').children[1].click()
  const preset=assistant.context()
  assert.notEqual(preset.text,initial.text)
  assert.notEqual(get('sweep').valueAsNumber,0)
  edit('volume',20)
  edit('volume',21)
  get('undo').click()
  assert.equal(assistant.context().text,preset.text)
  get('undo').click()
  assert.equal(assistant.context().text,initial.text)
  for (const invalid of ['null','[]','bad',JSON.stringify({...original,shape:'Remote'}),
       JSON.stringify({...original,volume:'5'}),JSON.stringify({...original,frequency:101}),
       JSON.stringify({...original,duration:2.01}),JSON.stringify({...original,post:true})]) {
    assert.throws(()=>assistant.apply(invalid))
    assert.equal(assistant.context().text,initial.text)
  }
  get('volume').parentElement.querySelector('button').click()
  assert.equal(focused,1)
  assert.deepEqual(JSON.parse(assistant.context().text),{volume:30})
  assert.throws(()=>assistant.apply(initial.text))
  assistant.apply('{"volume":44}')
  assert.equal(get('volume').valueAsNumber,44)
  assert.equal(plays.length+downloads.length,0)
  get('ask-all').click()
  assistant.context()
  assistant.apply(JSON.stringify({...original,sweep:-12}))
  assert.equal(get('sweep').valueAsNumber,-12)
  await get('play').onclick()
  assert.equal(plays.length,1)
  w.eval('audio.currentTime=0.1')
  callback()
  assert.equal(get('elapsed').textContent,'0.10 s')
  get('play').click()
  assert.equal(get('elapsed').textContent,'0.00 s')
  const before=assistant.context().text
  w.location.hash=mode==='tone'?'noise':'tone'
  w.dispatchEvent(new w.Event('hashchange'))
  assert.ok(get('undo').disabled)
  w.location.hash=mode
  w.dispatchEvent(new w.Event('hashchange'))
  assert.equal(assistant.context().text,before)
})

for (const mode of ['narration','announcement']) test(mode+' preview, edits and approval isolate paid speech',async t=>{
  let assistant,focused=0
  const calls=[]
  const {get,edit,spoken}=open(t,mode,[],w=>{
    w.HTMLDialogElement.prototype.showModal=function(){this.open=true}
    w.HTMLDialogElement.prototype.close=function(){this.open=false}
    w.appAssistant={register:api=>{assistant=api},focus:()=>focused++}
    w.studioRequest=async (service,body)=>{
      calls.push({service,body})
      return {filename:'take.wav',audio:'UklGRg==',mime:'audio/wav'}
    }
  })
  assert.equal(get('paid').hidden,false)
  assert.equal(get('play').disabled,true)
  edit('script','Read this.')
  get('script').setSelectionRange(5,9)
  get('ask-script').click()
  assert.equal(focused,1)
  assert.equal(assistant.context().text,'this')
  assistant.apply('that')
  assert.equal(get('script').value,'Read that.')
  get('undo-script').click()
  assert.equal(get('script').value,'Read this.')
  assistant.context()
  edit('script','New script.')
  assert.throws(()=>assistant.apply('Stale edit.'))
  get('review').click()
  assert.equal(get('consent').open,true)
  assert.equal(get('review-text').textContent,'New script.')
  assert.match(get('consent').textContent,/spends credits/)
  get('cancel').click()
  await get('approve').onclick()
  get('review').click()
  edit('script','Changed during review.')
  await get('approve').onclick()
  assert.equal(calls.length,0)
  assert.equal(spoken.length,0)
  get('review').click()
  await Promise.all([get('approve').onclick(),get('approve').onclick()])
  assert.equal(calls.length,1)
  const {service,body}=calls[0]
  assert.equal(service,'speech')
  assert.deepEqual({...body},{text:'Changed during review.',mode,confirmed:true,requestId:body.requestId})
  assert.match(body.requestId,/^[a-f0-9-]{36}$/)
  assert.equal(get('takes').querySelector('small').textContent,'take.wav')
  assert.match(get('takes').querySelector('audio').src,/^data:audio\/wav;base64,/)
  edit('script','a'.repeat(901))
  assert.ok(get('review').disabled)
})
