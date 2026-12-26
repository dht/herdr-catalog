export type Person = {
  id:string; name:string; role:'agent'|'subagent'|'background'; color:string; site:string|null
}

export const people:Person[] = [
  {id:'clay-builder', name:'Builder', role:'agent', color:'#ff853a', site:'clay-ecosystem'},
  {id:'modeler', name:'Modeler', role:'subagent', color:'#526ef4', site:'skyline'},
  {id:'listener', name:'Listener', role:'background', color:'#17b397', site:'journals'},
  {id:'critic', name:'Reviewer', role:'subagent', color:'#a067d2', site:null},
  {id:'writer', name:'Writer', role:'agent', color:'#e85967', site:null},
]
