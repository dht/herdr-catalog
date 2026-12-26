import '../noInspector'
import { useLayoutEffect, useRef, useState } from 'react'
import { DecisionEvidence, DecisionInput, type Evidence, type Prompt } from '@scratchpad/decision-ui'
import '@scratchpad/decision-ui/style.css'
import './inbox.css'

export type Letter = Prompt & {
  id:string; revision:string; title:string; context:string; asker:string; ticket?:string
  evidence?:Evidence; createdAt:string; status:'pending'|'resolved'|'acknowledged'
  answer?:string; resolvedAt?:string; acknowledgedAt?:string
}
type DeskProps = {
  records:Letter[]; demo?:boolean; online?:boolean; error?:string; loading?:boolean
  refresh:()=>void; reply:(record:Letter,answer:string)=>Promise<void>
}
const kinds={choice:'Choice',approval:'Approval',text:'Reply'}
const folders=['Pending','Resolved','All'] as const
type Folder=typeof folders[number]
const key=(row:Letter)=>row.id+'-'+row.revision
const stamp=(date:string)=>new Date(date).toLocaleString(undefined,{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})
const currentId=()=>new URLSearchParams(location.search).get('id')??''
const initials=(text:string)=>text.split(/[._-]/).filter(Boolean).map(s=>s[0]).join('').slice(0,2).toUpperCase()

function Logo(){
  return <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
    <rect width="34" height="34" rx="11" fill="#654cd6"/>
    <path d="M7 12 17 7l10 5-10 5Z" fill="#fff"/>
    <path d="m7 17 10 5 10-5M7 22l10 5 10-5" fill="none" stroke="#dcd4ff" strokeWidth="2.3" strokeLinecap="round"/>
  </svg>
}

function Sender({row}:{row:Letter}){
  return <span className={'sender '+row.kind} aria-hidden="true">{initials(row.asker)||'•'}</span>
}

const minList=260
function useListWidth(){
  const panel=useRef<HTMLElement>(null)
  const [space,measure]=useState(0)
  const [preferred,set]=useState<number>()
  useLayoutEffect(()=>{
    const el=panel.current!
    const update=()=>measure(el.clientWidth)
    update()
    if(typeof ResizeObserver==='undefined') return
    const observer=new ResizeObserver(update)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[])
  // Leave space for the chart and the response controls as the window narrows.
  const max=Math.max(minList,Math.min(990,space-414))
  const clamp=(n:number)=>Math.max(minList,Math.min(max,Math.round(n)))
  const width=clamp(preferred??(space-10)/4)
  const reset=()=>set(undefined)
  const separator=<div role="separator" className="resize-list" tabIndex={0} aria-orientation="vertical"
    aria-label="Resize request list" aria-controls="request-list" aria-valuemin={minList}
    aria-valuemax={max} aria-valuenow={width} aria-valuetext={width+' pixels'}
    title="Drag or use arrow keys to resize. Double-click or press Enter to reset."
    onDoubleClick={reset}
    onKeyDown={e=>{
      const step=e.shiftKey?64:16
      if(e.key==='ArrowLeft') set(clamp(width-step))
      else if(e.key==='ArrowRight') set(clamp(width+step))
      else if(e.key==='Home') set(minList)
      else if(e.key==='End') set(max)
      else if(e.key==='Enter') reset()
      else return
      e.preventDefault()
    }}
    onPointerDown={e=>{
      if(e.isPrimary&&e.button===0) e.currentTarget.setPointerCapture(e.pointerId)
    }}
    onPointerMove={e=>{
      if(e.currentTarget.hasPointerCapture(e.pointerId))
        set(clamp(e.clientX-panel.current!.getBoundingClientRect().left-e.currentTarget.offsetWidth/2))
    }}/>
  return {panel,width,separator}
}

export function DecisionDesk({records,demo=false,online=true,error,loading,refresh,reply}:DeskProps){
  const {panel,width,separator}=useListWidth()
  const [id,select]=useState(currentId)
  const [mobileDetail,show]=useState(demo||Boolean(currentId()))
  const [folder,setFolder]=useState<Folder>(id?'All':'Pending')
  const [search,query]=useState('')
  const [drafts,saveDrafts]=useState<Record<string,string>>({})
  const [saving,mark]=useState(false)
  const [failure,report]=useState('')
  const busy=useRef(false)
  const pending=records.filter(row=>row.status==='pending').length
  const counts={All:records.length,Pending:pending,Resolved:records.length-pending}
  const rows=records.filter(row=>folder==='All'||(row.status==='pending')===(folder==='Pending'))
    .filter(row=>[row.asker,row.ticket,row.title,row.context].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const active=id?rows.find(row=>row.id===id):rows[0]
  const draft=active?drafts[key(active)]??'':''
  const isPending=active?.status==='pending'
  function navigate(next='',tab:Folder=folder,value=search){
    if(busy.current)return
    report('');select(next);show(!!next);setFolder(tab);query(value)
    const url=new URL(location.href)
    if(next)url.searchParams.set('id',next)
    else url.searchParams.delete('id')
    history.replaceState(null,'',url)
  }
  async function send(row:Letter){
    if(busy.current || !draft.trim() || !online || row.status!=='pending') return
    busy.current=true; mark(true);report('')
    try {
      await reply(row,draft)
      saveDrafts(previous=>{const copy={...previous};delete copy[key(row)];return copy})
      busy.current=false
      navigate(row.id,'Resolved','')
    }catch(e){
      report(e instanceof Error?e.message:'Reply could not be saved.')
    }finally{busy.current=false;mark(false)}
  }
  function reset(){
    if(busy.current)return
    if(demo){saveDrafts({});navigate('','Pending','');show(true)}
    refresh()
  }
  return <main className={'desk'+(mobileDetail?' detail':'')}>
    <header className="mast">
      <Logo/><h1>{demo?'OpenUI demo':'Inbox'}</h1>
      <span className={'signal '+(demo?'example':online?'live':'offline')}>
        {demo?'Fictional data':loading?'Connecting':online?'Local · Live':'Offline'}</span>
      <nav><a href={demo?'?view=inbox':'?view=openui'}>{demo?'Inbox':'OpenUI demo'}</a><a href="?view=scenes">Scenes ↗</a></nav>
    </header>
    {demo && <div className="demo-note"><span><b>Try a decision.</b> Explore the charts and test a response. Nothing leaves this page.</span>
      <button disabled={saving} onClick={reset}>↺ Reset demo</button></div>}
    {!demo && error && <div className="notice" role="alert">{error}<button disabled={saving} onClick={refresh}>Retry</button></div>}
    <section ref={panel} className="mail" style={{gridTemplateColumns:width+'px 10px minmax(0,1fr)'}}>
      <aside id="request-list" className="mailbox" aria-label="Requests">
        <div className="mailtools">
          <div className="mailtitle"><h2>{demo?'Examples':'Requests'}</h2>
            {!demo&&<button aria-label="Refresh Inbox" disabled={saving||loading} onClick={refresh}>↻</button>}</div>
          <div className="search"><svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            <circle cx="7.5" cy="7.5" r="5.4"/><path d="m11.5 11.5 4 4"/></svg>
            <input type="search" aria-label="Search requests" placeholder="Search requests" disabled={saving}
              value={search} onChange={e=>navigate('',folder,e.target.value)}/></div>
          <div className="folders">{folders.map(f=><button key={f} aria-pressed={folder===f} disabled={saving}
            onClick={()=>navigate('',f)}>{f} <span>{counts[f]}</span></button>)}</div>
        </div>
        <div className="letters">{rows.map(row=>
          <button key={row.id} disabled={saving} className="letter" aria-current={active?.id===row.id} onClick={()=>navigate(row.id)}>
            <Sender row={row}/><span className="subject">
              <span className="from">{row.asker}</span>
              <strong>{row.title}</strong>
              <span className="snippet">{row.context}</span>
              <span className="metadata"><span className={'category '+row.kind}>{kinds[row.kind]}</span>
                <time dateTime={row.createdAt}>{demo?'Sample':stamp(row.createdAt)}</time></span>
            </span>
          </button>)}
          {!rows.length&&<p className="blank">{loading?'Checking for requests…':search?'No matching requests.':error?'Waiting for the local server.':folder==='Pending'?'No pending requests.':'Nothing here yet.'}</p>}
        </div>
      </aside>
      {separator}
      <article className="letterview" key={active?.id??'empty'} aria-label="Request preview">
        <button className="back" disabled={saving} onClick={()=>navigate()}>← Back to list</button>
        {failure && <p role="alert" className="error">{failure}</p>}
        {active ? <div className="paper">
          <div className="byline"><Sender row={active}/>
            <div><strong>{active.asker}</strong><small>{demo?'Fictional sender':stamp(active.createdAt)}{active.ticket&&' · '+active.ticket}</small></div>
            <span className={'state '+active.status}>{isPending?kinds[active.kind]:active.status==='acknowledged'?'Acknowledged':'Resolved'}</span>
          </div>
          <h2>{active.title}</h2><p className="context" dir="auto">{active.context}</p>
          {active.evidence&&<DecisionEvidence key={key(active)} evidence={active.evidence}/>}
          {isPending?<div className="compose">
            <DecisionInput key={key(active)} kind={active.kind} options={active.options} suggestion={active.suggestion} value={draft} disabled={saving}
              onChange={text=>saveDrafts(prev=>({...prev,[key(active)]:text}))}/>
            <div className="sendline"><small>{[...draft].length>4000?'Use at most 4,000 characters.':
              demo?'Preview only · resets on reload':'Saves locally for the requesting agent.'}</small>
              <button className="confirm" disabled={saving||!online||!draft.trim()||[...draft].length>4000}
                onClick={()=>void send(active)}>{saving?'Saving…':demo?'Try response':active.kind==='text'?'Send reply':'Confirm decision'} <span>→</span></button>
            </div>
          </div>:<div className="answered" role="status"><strong>{demo?'Demo response':'Your response'}</strong>
            <p dir="auto">{active.answer}</p>
            <small>{demo?'Stored only for this preview':active.acknowledgedAt?'Acknowledged '+stamp(active.acknowledgedAt):active.resolvedAt?'Recorded '+stamp(active.resolvedAt):''}</small></div>}
        </div>:<div className="empty">
          <Logo/><h2>{loading?'Loading Inbox…':id?'Request unavailable':error?'Connect to your local Inbox':search?'No matching requests':'You’re all caught up'}</h2>
          <p>{id?'Select a request from the list.':error?'Start pnpm dev in Scratchpad. You can explore a fictional decision while offline.':
            'New requests appear here as agents ask for decisions.'}</p>
          {!demo&&<a href="?view=openui">Try the OpenUI demo →</a>}
        </div>}
      </article>
    </section>
  </main>
}
