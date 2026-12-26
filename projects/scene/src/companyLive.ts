// Treat the event stream as a wake-up signal only. Snapshots always come
// from the same revision-checked endpoint, including after reconnects.
export async function followCompany(token:string, signal:AbortSignal, refresh:()=>void) {
  const response=await fetch('/api/company/events',{
    headers:{'x-clay-company':'1','x-clay-token':token},
    cache:'no-store',redirect:'error',signal,
  })
  if(!response.ok || !response.body || !response.headers.get('content-type')?.startsWith('text/event-stream'))
    throw Error('Live updates unavailable.')
  const reader=response.body.getReader()
  const decoder=new TextDecoder()
  let partial=''
  try {
    while(!signal.aborted) {
      const {done,value}=await reader.read()
      if(done) break
      partial+=decoder.decode(value,{stream:true})
      const messages=partial.split(/\r?\n\r?\n/)
      partial=messages.pop()!
      if(messages.some(message=>message==='data: refresh')) refresh()
      if(partial.length>4096) throw Error('Unexpected stream format.')
    }
  } finally {await reader.cancel().catch(()=>{})}
}

type Timed={at:number}
export function replayWindow<T extends Timed>(frames:T[], night:boolean, now:number) {
  const date=new Date(now)
  const from=night?new Date(date).setHours(-2,0,0,0):now-86400000
  const to=night?Math.min(now,new Date(date).setHours(7,0,0,0)):now
  const start=frames.findIndex(item=>item.at>=from)
  if(start<0 || frames[start].at>to) return []
  // Include the state already in effect at the window boundary so even a
  // single overnight change can be inspected before and after.
  const visible=frames.slice(start).filter(item=>item.at<=to)
  if(start>0 && frames[start].at>from) visible.unshift({...frames[start-1],at:from,label:'Opening state'})
  return visible
}
