// Ambient lines are fixed. Only explicitly queued PA messages may supply other speech.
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
  busy?:()=>boolean
  playStream?:(response:Response,context:AudioContext,volume:number,signal:AbortSignal)=>Promise<void>
  confirm?:(line:string,signal:AbortSignal,queued?:boolean)=>Promise<boolean>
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
  {pa,token,confirm,playStream,busy}:Options={}) {
  const volume=pa?.volume??.65
  const min=pa?.minSeconds??120, max=pa?.maxSeconds??300
  let audio:AudioContext|undefined
  let playback:AbortController|undefined
  let claim:AbortController|undefined
  let poll:ReturnType<typeof setTimeout>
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

  function speak(text:string,ended?:(played:boolean)=>void){
    if(!speechAvailable())return ended?.(false)
    const synth=window.speechSynthesis
    // The speech queue is shared. Do not enqueue behind another reader.
    if(synth.speaking || synth.pending || synth.paused)return ended?.(false)
    try {
      const voice=englishVoice(synth)
      if(!voice){
        if(ended)return ended(false)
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
      let started=false
      line.voice=voice
      line.lang=voice.lang
      line.pitch=.83
      line.rate=.94
      line.volume=volume
      line.onend=()=>{
        if(active!==line)return
        active=undefined
        ended?.(started)
        if(demoDone)stopDemo()
      }
      // Keep the caption visible if speech was denied or interrupted.
      line.onerror=()=>{
        if(active!==line)return
        active=undefined
        ended?.(false)
      }
      line.onstart=()=>{
        started=true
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
      ended?.(false)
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
        if(!demo && response.status===404){
          // Keep the caption without holding the speaker until its visual timeout.
          playback=undefined
          return
        }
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

  function scheduleQueue(){
    clearTimeout(poll)
    if(enabled && !demoDone && !document.hidden && token && volume)
      poll=setTimeout(checkQueue,3000)
  }

  function available(){
    const synth=window.speechSynthesis
    if(!enabled || demoDone || document.hidden || playback || active || waiting || busy?.() ||
      synth?.speaking || synth?.pending || synth?.paused)return false
    if(pa?.voice==='elevenlabs')return !!(pa.voiceId && window.AudioContext && playStream)
    try {return speechAvailable() && !!englishVoice(synth)} catch {return false}
  }

  async function checkQueue(){
    if(!token || claim)return
    if(!available())return scheduleQueue()
    const controller=claim=new AbortController()
    const {signal}=controller
    const request=(body:Record<string,unknown>)=>window.fetch('/api/company/pa/queue',{
      method:'POST',redirect:'error',cache:'no-store',signal,
      headers:{'content-type':'application/json','x-clay-token':token,'x-clay-company':'1'},
      body:JSON.stringify(body),
    })
    // Leave headroom before the server's 90-second claim expires, including
    // any time spent in the consent dialog. Never acknowledge partial playback.
    const deadline=setTimeout(()=>{
      controller.abort()
      cancelSpeech()
    },80_000)
    signal.addEventListener('abort',()=>clearTimeout(deadline),{once:true})
    let showing=false, outstanding=''
    function caption(text:string){
      clearTimeout(clear)
      showing=true
      onCaption(text)
    }
    try {
      const response=await request({action:'claim'})
      if(!response.ok || signal.aborted)return
      const {message}=await response.json()
      if(signal.aborted || !message)return
      const {id,text}=message
      if(typeof id!=='string' || !id || typeof text!=='string' || !text.trim())return
      outstanding=id
      if(!available())return
      if(pa?.voice==='elevenlabs'){
        if(!playStream)return
        const context=audio??=new window.AudioContext()
        if(context.state==='suspended')await context.resume()
        if(signal.aborted || !available())return
        const stream=(cacheOnly:boolean)=>request({action:'stream',id,voiceId:pa.voiceId,cacheOnly})
        let clip=await stream(true)
        if(signal.aborted || !available())return
        if(clip.status===404 && confirm){
          const approved=await confirm(text,signal,true)
          if(signal.aborted || document.hidden)return
          if(!approved){
            outstanding=''
            await request({action:'dismiss',id})
            return
          }
          if(!available())return
          caption('Preparing the announcement…')
          clip=await stream(false)
        }
        if(signal.aborted || !clip.ok || !available())return
        caption(text)
        intercom?.key()
        await playStream(clip,context,volume,signal)
      } else {
        caption(text)
        const played=await new Promise<boolean>(resolve=>{
          signal.addEventListener('abort',()=>resolve(false),{once:true})
          speak(text,resolve)
        })
        if(!played)return
      }
      if(!signal.aborted && !document.hidden){
        outstanding=''
        await request({action:'played',id})
      }
    } catch {
      // A lost response after playback leaves delivery uncertain. Never report
      // success on a failed or interrupted clip.
    } finally {
      // Failed playback can retry immediately. An interrupted tab or failed
      // request falls back to automatic lease expiry.
      if(outstanding && !signal.aborted && !document.hidden){
        try {await request({action:'release',id:outstanding})} catch {}
      }
      clearTimeout(deadline)
      if(claim===controller){
        claim=undefined
        controller.abort()
        if(showing)onCaption('')
        scheduleQueue()
      }
    }
  }

  function announce(){
    if(document.hidden || (!enabled && !demoDone))return
    if(playback || claim || active || waiting)return schedule()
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

  function cancelSpeech(){
    if(active){
      const synth=window.speechSynthesis
      active=undefined
      // cancel() empties the entire queue. Leave any queued third-party speech alone.
      if(!synth.pending)synth.cancel()
    }
  }

  function silence(){
    clearTimeout(next)
    clearTimeout(poll)
    claim?.abort()
    claim=undefined
    hideCaption()
    cancelSpeech()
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
    if(enabled){schedule();scheduleQueue()}
    else detach()
    done()
  }

  function visibility(event:Event){
    if(document.hidden || event.type==='pagehide'){
      if(demoDone)stopDemo()
      else silence()
      clearTimeout(next)
      clearTimeout(poll)
    }else if(enabled && !demoDone){schedule();scheduleQueue()}
  }

  return {
    start(){
      if(enabled)return
      stopDemo()
      enabled=true
      attach()
      announce()
      scheduleQueue()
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
