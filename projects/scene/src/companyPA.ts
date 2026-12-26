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
      line.onend=line.onerror=()=>{if(active===line)active=undefined}
      line.onstart=()=>{
        // If the operator muted before synthesis began, stop our delayed line.
        if(active!==line && !synth.pending)synth.cancel()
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
    if(!enabled || document.hidden)return
    // Draw from all but the last message, without retrying random choices.
    const pick=Math.floor(Math.random()*(announcements.length-(previous<0?0:1)))
    previous=previous>=0 && pick>=previous?pick+1:pick
    const text=announcements[previous]
    onCaption(text)
    speak(text)
    clear=setTimeout(hideCaption,9000)
    schedule()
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

  function visibility(event:Event){
    if(document.hidden || event.type==='pagehide')silence()
    else schedule()
  }

  return {
    start(){
      if(enabled)return
      enabled=true
      intercom=createIntercom?.()
      window.addEventListener('pagehide',visibility)
      window.addEventListener('pageshow',visibility)
      document.addEventListener('visibilitychange',visibility)
      announce()
    },
    stop(){
      if(!enabled)return
      enabled=false
      window.removeEventListener('pagehide',visibility)
      window.removeEventListener('pageshow',visibility)
      document.removeEventListener('visibilitychange',visibility)
      intercom?.close()
      intercom=undefined
      silence()
    },
  }
}
