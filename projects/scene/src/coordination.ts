import type { Person, Site } from './data'

// Leave the southeast corner open for the command pad.
export const lots: Record<string,[number,number]> = {
  'clay-ecosystem':[-2.1,-2.24], workspace:[-4,.65], skyline:[4,.65],
  journals:[-1.08,2.14], 'slack-swarm':[2.1,-2.24],
}
export const command = [1.7,.93,3.95] as const
export const eye = [0,18.5,13] as const
export const target = [0,1.94,0] as const
export const floorStep = .51
export const roof = (site:Site,lifted=false) => .19 + floorStep*site.floors.length + (lifted ? .68 : 0)

export function cityZoom(width:number,height:number,sites:Site[]) {
  const angle=Math.atan2(eye[1]-target[1],eye[2]-target[2])
  const span=sites.reduce((tallest,site)=>{
    const top=(roof(site,true)+2.02-target[1])*Math.cos(angle)-(site.position[1]-.56)*Math.sin(angle)
    return Math.max(tallest,top+.75)
  },5.75)
  return Math.min(width/12.35,height/(2*span))
}

export function siteMarker(site:Site,lifted:boolean):[number,number,number] {
  if(site.position[1]<-1) return [0,roof(site,lifted)+2.02,-.56]
  return [site.position[0]>3 ? .35 : 0,0,site.radius+.61]
}

export function briefing(site:Site,people:Person[],assignments:Record<string,string|null>) {
  const team=people.filter(person=>assignments[person.id]===site.id)
  const phases=site.floors.flatMap(f=>f.phases)
  const progress=phases.filter(p=>p.status==='done').length
  const blocked=site.floors.filter(f=>f.phases.some(p=>p.status==='blocked'))
  const active=site.floors.find(f=>f.phases.some(p=>p.status==='active'))
  const open=site.floors.find(f=>f.phases.some(p=>p.status==='open'))
  const focus=blocked[0]??active??open??site.floors.at(-1)
  const status=blocked.length?'blocked':active?'active':open||!phases.length?'open':'done'
  return {team,progress,total:phases.length,blocked,focus,status} as const
}
