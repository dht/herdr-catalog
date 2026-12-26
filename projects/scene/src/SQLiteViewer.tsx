import {useEffect, useState} from 'react'
import {mount} from './mount'
import './sqliteViewer.css'

type Table = {name:string; count:number}
type Store = {id:string; title:string; tables:Table[]}
type Column = {name:string; type:string; primaryKey:boolean; notNull:boolean}
type Page = {columns:Column[]; rows:unknown[][]; total:number}
type Result<T> = {key:string; data?:T; failed?:boolean; time?:string}

const endpoint='/api/company/sqlite'
const number=new Intl.NumberFormat('en-US')
const clock=new Intl.DateTimeFormat('en-US',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})

function useRead<T>(url:string, revision:number) {
  const key=revision+' '+url
  const [result,set]=useState<Result<T>>()
  useEffect(()=>{
    if(!url)return
    const request=new AbortController()
    const timer=window.setTimeout(()=>request.abort(),10000)
    let current=true
    async function load(){
      try{
        const response=await window.fetch(url,{
          method:'GET',headers:{'x-clay-company':'1'},cache:'no-store',redirect:'error',signal:request.signal,
        })
        if(!response.ok || !response.headers.get('content-type')?.includes('application/json'))throw Error()
        const data=await response.json()
        if(current)set({key,data,time:clock.format(new Date())})
      }catch{
        if(current)set({key,failed:true})
      }finally{window.clearTimeout(timer)}
    }
    void load()
    return ()=>{current=false;window.clearTimeout(timer);request.abort()}
  },[url,key])
  // Never show an older response under the newly selected table name.
  return result?.key===key ? result : undefined
}

const paths={
  database:'M4 5a8 3 0 1 0 16 0 8 3 0 1 0-16 0v14a8 3 0 0 0 16 0V5M4 12a8 3 0 0 0 16 0',
  lock:'M6 10h12a1 1 0 0 1 1 1v9H5v-9a1 1 0 0 1 1-1ZM8 10V7a4 4 0 0 1 8 0v3M12 14v2',
  refresh:'M20 10a8 8 0 1 0-.7 6M20 4v6h-6',
  table:'M3 4h18v16H3ZM3 9h18M3 14.5h18M10 9v11',
  left:'m14 6-6 6 6 6',right:'m10 6 6 6-6 6',
}
function Icon({name}:{name:keyof typeof paths}){
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={paths[name]}/></svg>
}

function schemaView(page:Page,table:string){
  return <table aria-label={table+' schema'}>
    <thead><tr>{['Column','Type','Primary key','Not null'].map(name=><th key={name} scope="col">{name}</th>)}</tr></thead>
    <tbody>{page.columns.map(c=><tr key={c.name}>
      <th scope="row">{c.name}</th><td>{c.type || 'Untyped'}</td>
      <td>{c.primaryKey?'Yes':'No'}</td><td>{c.notNull?'Yes':'No'}</td>
    </tr>)}</tbody>
  </table>
}

function cell(value:unknown, column:string){
  if(value===null)return <i>NULL</i>
  if(value==='')return <i>Empty string</i>
  if(typeof value==='number' && ['created','played','claimed','dismissed','at_ms'].includes(column)){
    const date=new Date(value)
    if(Number.isFinite(date.getTime()))return <time dateTime={date.toISOString()} title={String(value)}>{date.toLocaleString()}</time>
  }
  const text=String(value)
  if(column==='title')return <span className="sq-title">{text}</span>
  if(column==='status')return <span className="sq-status" data-value={text}>{text}</span>
  return <span title={text}>{text}</span>
}

function dataView(page:Page,table:string,offset:number){
  return <table aria-label={table+' rows'}>
    <thead><tr><th className="sq-index" scope="col" aria-label="Row number">#</th>
      {page.columns.map(c=><th key={c.name} scope="col">{c.name}<small>{c.type}</small></th>)}
    </tr></thead>
    <tbody>{page.rows.map((row,i)=><tr key={i}>
      <th className="sq-index" scope="row">{number.format(offset+i+1)}</th>
      {page.columns.map((c,j)=><td key={c.name} data-numeric={typeof row[j]==='number'}>{cell(row[j],c.name)}</td>)}
    </tr>)}</tbody>
  </table>
}

function theme(){
  try{
    const stored=window.localStorage.getItem('scratchpad.color-scheme')
    if(stored==='light' || stored==='dark')return stored
  }catch{}
  return window.matchMedia?.('(prefers-color-scheme: light)').matches?'light':'dark'
}

export function SQLiteViewer(){
  const [palette]=useState(theme)
  const [revision,reload]=useState(0)
  const [storeId,setStore]=useState('')
  const [tableName,setTable]=useState('')
  const [offset,seek]=useState(0)
  const [limit,resize]=useState(50)
  const [schema,showSchema]=useState(false)
  const catalog=useRead<{stores:Store[]}>(endpoint,revision)
  const stores=catalog?.data?.stores??[]
  const store=stores.find(s=>s.id===storeId)??stores[0]
  const table=store?.tables.find(t=>t.name===tableName)??store?.tables[0]
  const url=table?endpoint+'?'+new URLSearchParams({
    store:store.id,table:table.name,offset:String(offset),limit:String(limit),
  }):''
  const result=useRead<Page>(url,revision)
  const page=result?.data
  const total=page?.total??table?.count??0
  const busy=!catalog || (!!table && !result)
  const error=catalog?.failed || result?.failed

  // A refreshed table can shrink while the user is on its last page.
  useEffect(()=>{
    if(page && offset && offset>=page.total)seek(Math.max(0,Math.floor((page.total-1)/limit)*limit))
  },[page,offset,limit])
  function choose(name:string){setTable(name);seek(0)}
  function refresh(){reload(n=>n+1)}

  return <main className="sq" aria-label="SQLite viewer" data-theme={palette}>
    <header>
      <h1><Icon name="database"/>SQLite</h1>
      <span className="sq-read"><Icon name="lock"/>Read only</span>
      {store && <select aria-label="Store" value={store.id} onChange={e=>{setStore(e.target.value);choose('')}}>
        {stores.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}
      </select>}
      {result?.time && <span className="sq-time">Updated {result.time}</span>}
      <button className="sq-refresh" aria-label="Refresh" title="Refresh stores and table" disabled={busy} onClick={refresh}>
        <Icon name="refresh"/><span>Refresh</span>
      </button>
    </header>
    {store && <aside aria-label="Tables">
      <h2>Tables</h2>
      {store.tables.map(t=><button key={t.name} aria-pressed={table?.name===t.name} onClick={()=>choose(t.name)}>
        <Icon name="table"/><span>{t.name}</span><small>{number.format(t===table?total:t.count)}</small>
      </button>)}
    </aside>}
    <section aria-label="Table contents" aria-busy={busy}>
      {table && <div className="sq-tools">
        <h2>{table.name}</h2>
        <select aria-label="Table" value={table.name} onChange={e=>choose(e.target.value)}>
          {store.tables.map(t=><option key={t.name}>{t.name}</option>)}
        </select>
        <div role="group" aria-label="Table view">
          <button aria-pressed={!schema} onClick={()=>showSchema(false)}>Rows</button>
          <button aria-pressed={schema} onClick={()=>showSchema(true)}>Schema</button>
        </div>
      </div>}
      {error ? <div className="sq-message" role="alert">
        <strong>{catalog?.failed?'Couldn’t load the stores':'Couldn’t load this table'}</strong>
        <button onClick={refresh}>Try again</button>
      </div> : busy ? <div className="sq-message" role="status">Loading {store?'table':'stores'}…</div>
      : !table || !page ? <div className="sq-message" role="status">No SQLite tables available</div>
      : <>
        <div key={url+schema} className="sq-grid" tabIndex={0} role="region" aria-label="Table scroll area">
          {schema ? schemaView(page,table.name) : dataView(page,table.name,offset)}
          {!schema && !page.rows.length && <div className="sq-message" role="status">No rows in this table</div>}
        </div>
        <footer>
          {schema ? <span>{page.columns.length} visible {page.columns.length===1?'column':'columns'}</span> : <>
            <span role="status">{page.rows.length ? number.format(offset+1)+'–'+number.format(offset+page.rows.length)+' of ' : ''}
              {number.format(total)} {total===1?'row':'rows'}</span>
            <select aria-label="Rows per page" value={limit} onChange={e=>{resize(Number(e.target.value));seek(0)}}>
              {[25,50,100].map(size=><option key={size} value={size}>{size} / page</option>)}
            </select>
            <button aria-label="Previous page" disabled={!offset} onClick={()=>seek(Math.max(0,offset-limit))}><Icon name="left"/></button>
            <button aria-label="Next page" disabled={offset+limit>=total || offset+limit>1_000_000} onClick={()=>seek(offset+limit)}><Icon name="right"/></button>
          </>}
        </footer>
      </>}
    </section>
  </main>
}

mount(<SQLiteViewer/>)
