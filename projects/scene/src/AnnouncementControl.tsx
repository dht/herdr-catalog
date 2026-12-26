import {useLayoutEffect, useMemo, useRef, useState} from 'react'
import {createCompanyPA, speechAvailable, type PASettings} from './companyPA'
import {createIntercom} from './paIntercom'
import {playStream} from './paPlayer'

export type {PASettings} from './companyPA'

type Props={
  pa?:PASettings
  token?:string
  disabled?:boolean
  onVoice?:(voice:PASettings['voice'])=>void
}

type Confirmation={line:string;queued?:boolean;answer:(approved:boolean)=>void}

export function AnnouncementControl({pa,token,disabled,onVoice}:Props){
  const [enabled,setEnabled]=useState(false)
  const [demo,setDemo]=useState(false)
  const [caption,setCaption]=useState('')
  const [pending,setPending]=useState<Confirmation>()
  const unavailable=useRef(disabled)
  useLayoutEffect(()=>{unavailable.current=disabled},[disabled])
  const provider=pa?.voice??'mac'
  const voice=provider==='mac'?speechAvailable():!!window.AudioContext && !!token

  // Polls supply fresh objects. Only a change in audio settings or session
  // should stop a running announcement and disarm the recurring schedule.
  const controller=useMemo(()=>createCompanyPA(setCaption,createIntercom,{
    pa,token,playStream,
    busy:()=>!!unavailable.current || !!document.querySelector('dialog[open]:not(.co-pa-confirm)'),
    confirm:(line,signal,queued)=>new Promise(resolve=>{
      const abort=()=>answer(false)
      function answer(approved:boolean){
        signal.removeEventListener('abort',abort)
        setPending(undefined)
        resolve(approved)
      }
      signal.addEventListener('abort',abort,{once:true})
      setPending({line,queued,answer})
    }),
  }),[provider,pa?.voiceId,pa?.volume,pa?.minSeconds,pa?.maxSeconds,token])
  useLayoutEffect(()=>{
    setEnabled(false)
    return ()=>controller.stop()
  },[controller])

  function preview(){
    if(demo)return controller.stopDemo()
    setDemo(true)
    controller.demo(()=>setDemo(false))
  }

  function toggle(){
    if(enabled)controller.stop()
    else controller.start()
    setEnabled(!enabled)
  }

  return <>
    <button type="button" className="co-pa-toggle" onClick={toggle}
      aria-label="Company announcements" aria-pressed={enabled}
      title={(enabled?'Turn off':'Turn on')+' Company announcements'+(voice?'':' (captions only)')}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {voice ? <>
          <path d="M3 9h4l5-4v14l-5-4H3Z"/>
          <path d={enabled?'M16 9q3 3 0 6M19 6q6 6 0 12':'M16 10l5 5m0-5-5 5'}/>
        </> : <>
          <rect x="2" y="5" width="20" height="14" rx="3"/>
          <path d="M10 10H7v4h3m7-4h-3v4h3"/>
        </>}
      </svg>
    </button>
    <button type="button" className="co-pa-demo" onClick={preview}
      aria-label={demo?'Stop PA demo':'Play PA demo'} aria-pressed={demo}
      title={demo?'Stop the demo':'Preview one announcement'+(voice?'':' (captions only)')}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
        {demo?<rect x="2" y="2" width="8" height="8" rx="1"/>:<path d="M2 1.7Q2 .6 3 .9l7.2 4.3q1 .8 0 1.6L3 11.1q-1 .3-1-.8Z"/>}
      </svg>
      <strong>{demo?'Stop demo':'PA demo'}</strong>
    </button>
    <div className="co-pa-voices" role="group" aria-label="PA voice">
      {(['mac','elevenlabs'] as const).map(id=>
        <button type="button" key={id} className="co-pa-voice" aria-pressed={provider===id}
          title={id==='mac'?'Local Mac speech':'Relay Six · Queued speech asks before generating a new clip'}
          disabled={disabled || !onVoice} onClick={()=>{if(provider!==id)onVoice?.(id)}}>
          {id==='mac'?'Mac':'ElevenLabs'}
        </button>)}
    </div>
    {pending && <dialog className="co-pa-confirm" aria-labelledby="co-pa-question"
      ref={node=>{if(node && !node.open)node.showModal()}} onCancel={()=>pending.answer(false)}>
      <h2 id="co-pa-question">Generate a Relay Six clip?</h2>
      <p>“{pending.line}”</p>
      <p>ElevenLabs will receive this line and may charge credits. Further plays use the saved clip.</p>
      <button type="button" onClick={()=>pending.answer(false)}>{pending.queued?'Dismiss message':'Cancel'}</button>
      <button type="button" disabled={disabled} onClick={()=>pending.answer(true)}>Generate once</button>
    </dialog>}
    <p className="co-pa-caption" aria-live={voice?'off':'polite'} aria-atomic="true">{caption}</p>
  </>
}
