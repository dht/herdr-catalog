// Fixed public lines only. Never read tickets, prompts or project names aloud.
import announcements from './pa-lines.json' with {type:'json'}

export type PASettings={
  voice:'mac'|'elevenlabs'
  voiceId:string
  volume:number
  minSeconds:number
  maxSeconds:number
}

type Options={
  pa?:PASettings
  token?:string
  confirm?:(line:string,signal:AbortSignal)=>Promise<boolean>
}

export function speechAvailable():boolean {
  return typeof window!=='undefined' && !!window.speechSynthesis &&
    typeof window.SpeechSynthesisUtterance==='function'
}

function englishVoice(synth:SpeechSynthesis) {
  const voices=synth.getVoices().filter(v=>v.localService && /^en([-_]|$)/i.test(v.lang))
  return voices.find(v=>/^(Samantha|Victoria|Karen|Moira|Ava)\b/i.test(v.name)) ??
    voices.find(v=>v.default) ?? voices[0]
}

type Intercom={key():void;close():void}

export function createCompanyPA(onCaption:(text:string)=>void, createIntercom?:()=>Intercom,
  {pa,token,confirm}:Options={}) {
  const volume=pa?.volume??.65
  const min=pa?.minSeconds??120, max=pa?.maxSeconds??300
  let audio:AudioContext|undefined
  let playback:AbortController|undefined
  let intercom:Intercom|undefined
  let enabled=false, previous=-1
  let next:ReturnType<typeof setTimeout>, clear:ReturnType<typeof setTimeout>
  let demoDone:(()=>void)|undefined
  let active:SpeechSynthesisUtterance|undefined
  let waiting:(()=>void)|undefined

  function hideCaption(){
    clearTimeout(clear)
    playback?.abort()
    playback=undefined
    if(waiting) window.speechSynthesis.removeEventListener('voiceschanged',waiting)
    waiting=undefined
    onCaption('')
  }

  function speak(text:string){
    if(!speechAvailable())return
    const synth=window.speechSynthesis
    // The speech queue is shared. Do not enqueue behind another reader.
    if(synth.speaking || synth.pending || synth.paused)return
    try {
      const voice=englishVoice(synth)
      if(!voice){
        // Some browsers populate voices asynchronously on their first request.
        if(!waiting){
          waiting=()=>speak(text)
          synth.addEventListener('voiceschanged',waiting)
        }
        return
      }
      if(waiting)synth.removeEventListener('voiceschanged',waiting)
      waiting=undefined
      const line=new window.SpeechSynthesisUtterance(text)
      line.voice=voice
      line.lang=voice.lang
      line.pitch=.83
      line.rate=.94
      line.volume=volume
      line.onend=()=>{
        if(active!==line)return
        active=undefined
        if(demoDone)stopDemo()
      }
      // Keep the caption visible if speech was denied or interrupted.
      line.onerror=()=>{if(active===line)active=undefined}
      line.onstart=()=>{
        // If the operator muted before synthesis began, stop our delayed line.
        if(active!==line && !synth.pending)synth.cancel()
        if(active===line && demoDone){
          // Allow slow or late-loaded voices to finish past the caption timeout.
          clearTimeout(clear)
          clear=setTimeout(stopDemo,20_000)
        }
      }
      active=line
      intercom?.key()
      synth.speak(line)
    } catch {
      // A browser may expose the API but deny playback. Keep the caption.
      active=undefined
    }
  }

  function schedule(){
    clearTimeout(next)
    next=setTimeout(announce,min*1000+Math.floor(Math.random()*(max-min)*1000))
  }

  async function playClip(index:number,voiceId:string){
    if(!token || !voiceId || !volume || !window.AudioContext)return
    const text=announcements[index]
    const demo=!!demoDone
    playback=new AbortController()
    const {signal}=playback
    const finish=demo?stopDemo:hideCaption
    const request=(cacheOnly:boolean)=>{
      return window.fetch('/api/company/pa',{
        method:'POST',redirect:'error',cache:'no-store',signal,
        headers:{'content-type':'application/json','x-clay-token':token,'x-clay-company':'1'},
        body:JSON.stringify({index,voiceId,cacheOnly}),
      })
    }
    try {
      // Unlock audio from the initiating gesture and keep it for scheduled clips.
      const context=audio??=new window.AudioContext()
      if(context.state==='suspended')await context.resume()
      if(signal.aborted)return
      let response=await request(true)
      if(signal.aborted)return
      if(response.status===404 && demo && confirm){
        clearTimeout(clear)
        const approved=await confirm(text,signal)
        if(signal.aborted)return
        if(!approved)return stopDemo()
        onCaption('Preparing the announcement…')
        clear=setTimeout(stopDemo,25_000)
        response=await request(false)
      }
      if(signal.aborted)return
      if(!response.ok){
        if(!demo && response.status===404)return
        throw Error()
      }
      const clip=await context.decodeAudioData(await response.arrayBuffer())
      if(signal.aborted)return
      const source=context.createBufferSource()
      const gain=context.createGain()
      gain.gain.value=volume
      source.buffer=clip
      source.connect(gain)
      gain.connect(context.destination)
      source.onended=()=>{if(!signal.aborted)finish()}
      signal.addEventListener('abort',()=>{
        source.onended=null
        source.stop()
        source.disconnect()
        gain.disconnect()
      },{once:true})
      onCaption(text)
      clearTimeout(clear)
      clear=setTimeout(finish,Math.ceil(clip.duration*1000)+1000)
      intercom?.key()
      source.start()
    } catch {
      if(signal.aborted)return
      onCaption(demo?'Speech unavailable. '+text:text)
      clearTimeout(clear)
      clear=setTimeout(finish,9000)
    }
  }

  function announce(){
    if(document.hidden || (!enabled && !demoDone))return
    if(playback || active || waiting)return schedule()
    clearTimeout(clear)
    // Draw from all but the last message, without retrying random choices.
    const pick=Math.floor(Math.random()*(announcements.length-(previous<0?0:1)))
    previous=previous>=0 && pick>=previous?pick+1:pick
    const text=announcements[previous]
    onCaption(text)
    clear=setTimeout(demoDone ? stopDemo : hideCaption,9000)
    if(!demoDone)schedule()
    if(pa?.voice==='elevenlabs')void playClip(previous,pa.voiceId)
    else if(volume)speak(text)
  }

  function silence(){
    clearTimeout(next)
    hideCaption()
    if(active){
      const synth=window.speechSynthesis
      active=undefined
      // cancel() empties the entire queue. Leave any queued third-party speech alone.
      if(!synth.pending)synth.cancel()
    }
  }

  function attach(){
    intercom??=createIntercom?.()
    window.addEventListener('pagehide',visibility)
    window.addEventListener('pageshow',visibility)
    document.addEventListener('visibilitychange',visibility)
  }

  function detach(){
    window.removeEventListener('pagehide',visibility)
    window.removeEventListener('pageshow',visibility)
    document.removeEventListener('visibilitychange',visibility)
    if(audio && audio.state!=='closed')void audio.close().catch(()=>{})
    audio=undefined
    intercom?.close()
    intercom=undefined
  }

  function stopDemo(){
    if(!demoDone)return
    const done=demoDone
    demoDone=undefined
    silence()
    if(enabled)schedule()
    else detach()
    done()
  }

  function visibility(event:Event){
    if(document.hidden || event.type==='pagehide'){
      if(demoDone)stopDemo()
      else silence()
      clearTimeout(next)
    }else if(enabled && !demoDone)schedule()
  }

  return {
    start(){
      if(enabled)return
      stopDemo()
      enabled=true
      attach()
      announce()
    },
    demo(done:()=>void){
      if(document.hidden || demoDone)return done()
      if(enabled)silence()
      else attach()
      demoDone=done
      announce()
    },
    stopDemo,
    stop(){
      if(!enabled && !demoDone)return
      enabled=false
      if(demoDone)stopDemo()
      else {silence();detach()}
    },
  }
}
