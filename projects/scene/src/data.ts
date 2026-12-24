import { lots } from './coordination'
import state from '../../../herdr/data/state.json'

export const phaseColors = {
  done: '#16b58c', active: '#5578f2', blocked: '#fa794b', open: '#bccad8',
}
export const nightColors: typeof phaseColors = {
  done: '#41dabb', active: '#83a3ff', blocked: '#ff996a', open: '#8499af',
}
export type Phase = { name: string; status: keyof typeof phaseColors }
export type Floor = { id: string; name: string; doneWhen: string; phases: Phase[] }
export type Site = { id: string; name: string; position:[number,number]; radius:number; floors:Floor[] }
export type Person = {
  id:string; name:string; role:'agent'|'subagent'|'background'; color:string; site:string|null
}

type Ticket = {id:string; title:string; doneWhen:string; effort:string; status:string; phases?:string[]; completedPhases?:number}

function ticketFloor(ticket:Ticket):Floor {
  const names = ticket.phases ?? ['Plan','Build','Review']
  const done = ticket.status==='done' ? names.length : Math.min(names.length-1,ticket.completedPhases??0)
  const phases = names.map((name,i):Phase=>({
    name, status: i<done ? 'done' : i===done && (ticket.status==='active'||ticket.status==='blocked') ? ticket.status : 'open',
  }))
  return {id:ticket.id,name:ticket.title,doneWhen:ticket.doneWhen,phases}
}

const tickets: Ticket[] = state.tickets
const projects:{id:string; title:string}[] = state.efforts
export const sites:Site[] = projects.map(({id,title},i)=>{
  const floors=tickets.filter(t=>t.effort===id).map(ticketFloor)
  const phases=floors.reduce((n,f)=>n+f.phases.length,0)
  return {id,name:title,position:lots[id]??[(i%3-1)*3.6,5+Math.floor(i/3)*3.6],
    radius:Math.min(1.55, Math.max(0.91,Math.sqrt(phases)*0.335)),floors}
})

export const people:Person[] = [
  {id:'clay-builder', name:'Builder', role:'agent', color:'#ff853a', site:'clay-ecosystem'},
  {id:'modeler', name:'Modeler', role:'subagent', color:'#526ef4', site:'skyline'},
  {id:'listener', name:'Listener', role:'background', color:'#17b397', site:'journals'},
  {id:'critic', name:'Reviewer', role:'subagent', color:'#a067d2', site:null},
  {id:'writer', name:'Writer', role:'agent', color:'#e85967', site:null},
]

// Fictional support work belongs to each movable worker, including when moved.
// The assignable crew below each site is separate from these child activities.
export const support:Record<string,{subagents:string[];background:string[]}> = {
  'clay-builder':{subagents:['Planner','UI implementer'],background:['Type check']},
  modeler:{subagents:['Materials'],background:['Preview','Mesh validation']},
  listener:{subagents:[],background:['Audio import']},
  critic:{subagents:[],background:[]},
  writer:{subagents:[],background:[]},
}
