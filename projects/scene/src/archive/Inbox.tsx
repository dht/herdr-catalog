import { useCallback, useEffect, useRef, useState } from 'react'
import { DecisionDesk, type Letter } from './DecisionDesk'
import { mount } from '../mount'

type Snapshot={token:string;records:Letter[]}
async function request(submit?:{token:string;row:Letter;answer:string}):Promise<Snapshot>{
  const headers:Record<string,string>={'X-Clay-Inbox':'1'}
  if(submit){
    headers['Content-Type']='application/json'
    headers['X-Clay-Token']=submit.token
  }
  const response=await fetch('/api/inbox',{
    method:submit?'POST':'GET', cache:'no-store', headers, redirect:'error',
    signal:AbortSignal.timeout(8000),
    body:submit?JSON.stringify({id:submit.row.id,revision:submit.row.revision,answer:submit.answer}):undefined,
  })
  if(!response.headers.get('content-type')?.includes('application/json'))throw Error('The Inbox requires pnpm dev.')
  const data=await response.json()
  if(!response.ok)throw Error(data.error||'The Inbox is unavailable.')
  if(!data.token||!Array.isArray(data.records))throw Error('Incomplete Inbox response.')
  return data
}

function Inbox(){
  const [state,set]=useState<Snapshot>()
  const [error,report]=useState('')
  const pending=useRef(false)
  const seq=useRef(0)
  const refresh=useCallback(async()=>{
    if(pending.current)return
    const n=++seq.current
    try{
      const data=await request()
      if(n===seq.current){
        set(prev=>JSON.stringify(prev)===JSON.stringify(data)?prev:data)
        report('')
      }
    }catch{if(n===seq.current)report('Cannot refresh the local Inbox. Run pnpm dev and reconnect.')}
  },[])
  useEffect(()=>{
    let live=true, timer:number
    async function tick(){
      await refresh()
      if(live)timer=window.setTimeout(tick,3000)
    }
    void tick()
    return ()=>{live=false;seq.current++;clearTimeout(timer)}
  },[refresh])
  async function reply(row:Letter,answer:string){
    if(!state||error)throw Error('Reconnect to the Inbox first.')
    pending.current=true
    seq.current++
    try{set(await request({token:state.token,row,answer}))}
    finally{pending.current=false;void refresh()}
  }
  return <DecisionDesk records={state?.records??[]} loading={!state&&!error} online={!!state&&!error}
    error={error} refresh={refresh} reply={reply}/>
}
mount(<Inbox/>)
