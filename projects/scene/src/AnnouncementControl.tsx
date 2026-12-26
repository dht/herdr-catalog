import {useEffect, useRef, useState} from 'react'
import {createCompanyPA, speechAvailable} from './companyPA'
import {createIntercom} from './paIntercom'

export function AnnouncementControl(){
  const pa=useRef<ReturnType<typeof createCompanyPA> | null>(null)
  const [enabled,setEnabled]=useState(false)
  const [caption,setCaption]=useState('')
  const [voice]=useState(speechAvailable)
  useEffect(()=>()=>pa.current?.stop(),[])

  function toggle(){
    if(enabled){
      pa.current?.stop()
      setCaption('')
    }else{
      // WebKit requires the first utterance to follow the user's gesture.
      pa.current??=createCompanyPA(setCaption,createIntercom)
      pa.current.start()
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
    <p className="co-pa-caption" aria-live={voice?'off':'polite'} aria-atomic="true">{caption}</p>
  </>
}
