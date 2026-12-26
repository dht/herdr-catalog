// Fixed public lines only. Never read tickets, prompts or project names aloud.
const announcements=[
  'All robots are requested to return borrowed gravity to the lower deck.',
  'A reminder from Facilities. The charging station is not a breakfast buffet.',
  'Please keep the transit bridges clear. This includes invisible robots.',
  'The lost and found has received a very small sense of purpose. Please claim it.',
  'Attention, maintenance units. The squeak on platform two is now a protected feature.',
  'All robots, please blink in shifts. The lights flicker when you do it together.',
  'Please stop watering the server racks. The green lights mean they are fine.',
  'A courtesy reminder. Floating three inches above the floor still counts as loitering.',
  'Robots attending the silence workshop, please leave your notification sounds at the door.',
  'Please return all spare minutes to the clock before leaving the facility.',
]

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

export function createCompanyPA(onCaption:(text:string)=>void, createIntercom?:()=>Intercom) {
  let intercom:Intercom|undefined
  let enabled=false, previous=-1
  let next:ReturnType<typeof setTimeout>, clear:ReturnType<typeof setTimeout>
  let demoDone:(()=>void)|undefined
  let active:SpeechSynthesisUtterance|undefined
  let waiting:(()=>void)|undefined

  function hideCaption(){
    clearTimeout(clear)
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
      line.volume=.65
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
    next=setTimeout(announce,120_000+Math.floor(Math.random()*180_000))
  }

  function announce(){
    if(document.hidden || (!enabled && !demoDone))return
    // Draw from all but the last message, without retrying random choices.
    const pick=Math.floor(Math.random()*(announcements.length-(previous<0?0:1)))
    previous=previous>=0 && pick>=previous?pick+1:pick
    const text=announcements[previous]
    onCaption(text)
    clear=setTimeout(demoDone ? stopDemo : hideCaption,9000)
    if(!demoDone)schedule()
    speak(text)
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
