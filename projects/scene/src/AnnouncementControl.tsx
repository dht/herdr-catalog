import {useEffect, useRef, useState} from 'react'
import {createCompanyPA, speechAvailable} from './companyPA'
import {createIntercom} from './paIntercom'

export function AnnouncementControl(){
  const pa=useRef<ReturnType<typeof createCompanyPA> | null>(null)
  const [enabled,setEnabled]=useState(false)
  const [demo,setDemo]=useState(false)
  const [caption,setCaption]=useState('')
  const [voice]=useState(speechAvailable)
  useEffect(()=>()=>pa.current?.stop(),[])

  // WebKit needs speech to start synchronously from the user's gesture.
  function controller(){
    return pa.current??=createCompanyPA(setCaption,createIntercom)
  }

  function preview(){
    if(demo)return pa.current?.stopDemo()
    setDemo(true)
    controller().demo(()=>setDemo(false))
  }

  function toggle(){
    if(enabled){
      pa.current?.stop()
      setCaption('')
    }else{
      controller().start()
    }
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
    <p className="co-pa-caption" aria-live={voice?'off':'polite'} aria-atomic="true">{caption}</p>
  </>
}
