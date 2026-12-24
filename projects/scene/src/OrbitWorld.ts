import { Vector3 } from 'three'

const colors = [
  ['#ff6640','#ffe5a3'], ['#6367ff','#72f7ff'], ['#de50aa','#ffd2df'],
  ['#0d9e96','#beffc5'], ['#d38335','#f8f5cc'],
]

export function framing(count:number, width:number, height:number) {
  // Keep each label under its own planet, including on narrow screens.
  if(count===4) {
    const compact=width<860 || width/height<1.72
    return {compact,zoom:Math.min(width/(compact?6.8:12.1),height/(compact?6.9:4.3))}
  }
  const compact=width/height<1.28
  const zoom=count>4 ? Math.min(width,height)/(4.8*Math.sqrt(count)) :
    Math.min(width/(compact?6.4:10.3),height/(compact?6.6:4.3))
  return {compact,zoom}
}

export function layout(count:number, compact:boolean) {
  // The anchors pull against pairwise repulsion.
  const bodies = Array.from({length:count}, (_, i) => {
    const angle = i*2.39996
    const radius = i===0 ? 1.05 : i===1 ? 0.82 : 0.72
    let anchor = new Vector3(0,0,0)
    if (count===2) anchor.set((i?1:-1)*1.75,0,0.6-i)
    if (count===3) {
      const wide = compact ? 1.53 : 2.94
      anchor = i===0 ? new Vector3(0,compact?1.73:0.57,0.7)
        : new Vector3(i===1?-wide:wide,compact?-1.23:i===1?-0.44:-0.25,i===1?-0.84:0.18)
    }
    if (count===4) {
      if (compact) anchor.set(i%2?1.67:-1.67,i<2?1.72:-1.23,Math.cos(angle))
      else anchor.set([-1.45,-4.23,1.45,4.23][i],[0.72,-0.15,-0.24,0.53][i],Math.cos(angle))
    }
    if (count>4) {
      const distance = 1.95*Math.sqrt(i)
      anchor.set(distance*Math.cos(angle),distance*Math.sin(angle),Math.sin(angle*2))
    }
    const p = anchor.clone().multiplyScalar(0.83).add(new Vector3(0.26*Math.sin(angle),-0.36*Math.cos(angle),-0.65*Math.cos(2*angle)))
    if(count===4) p.lerp(anchor,0.8)
    return {anchor, p, v:new Vector3(), a:new Vector3(), radius, colors:colors[i%colors.length]}
  })
  const d = new Vector3()
  let ticks = 0
  const step = 1/90
  function advance() {
    if(ticks>=540) return false
    for(const b of bodies) b.a.subVectors(b.anchor,b.p).multiplyScalar(3)
    for(let i=0;i<count;i++) for(let j=0;j<i;j++){
      const a=bodies[i], b=bodies[j]
      d.subVectors(a.p,b.p)
      const force=3.1/(d.lengthSq()+0.16)**1.5
      a.a.addScaledVector(d,force)
      b.a.addScaledVector(d,-force)
    }
    for(const b of bodies){
      b.v.addScaledVector(b.a,step).multiplyScalar(Math.exp(-2.1*step))
      b.p.addScaledVector(b.v,step)
    }
    if(++ticks===540) for(const b of bodies) b.v.set(0,0,0)
    return ticks<540
  }
  return {bodies, advance, step}
}

export type Job = {
  worker:string; id:string; goal:string; status:'working'|'done'|'failed'|'cancelled'|'stopping'
  started:number; result?:string; error?:string
}
export type Snapshot = { token:string; jobs:Job[] }
export type Command = { action:'start'; worker:string; goal:string; task:string }
  | { action:'stop'; worker:string; id:string }
export const busy = (job:Job) => job.status==='working'||job.status==='stopping'

export async function request(command?:Command, token?:string):Promise<Snapshot> {
  const headers:Record<string,string> = {'X-Clay-Orbit':'1'}
  if(command){
    if(!token) throw Error('Reconnect to the local server first.')
    headers['X-Clay-Token']=token
    headers['Content-Type']='application/json'
  }
  const response = await fetch('/api/orbit', {
    method: command?'POST':'GET', headers, cache:'no-store', redirect:'error',
    body: command ? JSON.stringify(command) : undefined,
    signal: AbortSignal.timeout(command?15000:5000),
  })
  if(!response.headers.get('content-type')?.includes('application/json')) throw Error('Orbit requires the local development server.')
  const data = await response.json()
  if(!response.ok) throw Error(data.error||'The local worker could not complete this request.')
  if(!data.token || !Array.isArray(data.jobs)) throw Error('Invalid Orbit response.')
  return data
}
