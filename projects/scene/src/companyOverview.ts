// The overview is a read model. Never fetch job results, CLI output or command tokens here.
type Named = {id:string; title:string}
type Goal = Named & {codename?:string; emoji?:string; kind?:string}
type Ticket = Named & {
  effort:string; status:string; next:string; doneWhen:string; phases?:string[]; completedPhases?:number
}
export type Board = {
  sample?:boolean
  goals:Goal[]
  efforts:(Named & {goal:string})[]
  tickets:Ticket[]
  sessions:(Named & {ticket:string; status?:string})[]
  attention:(Named & {target:string; kind?:string; status?:string})[]
  history:{at:string; added:string[]}[]
}
type Assignment = {id:string; name:string; role:string; status:string; goal:string; ticket?:string}
export type Overview = {board:Board; assignments:Assignment[]; revision:number; boardRevision?:string}

export async function readOverview(signal:AbortSignal):Promise<Overview>{
  const response=await fetch('/api/company/overview',{
    headers:{'x-clay-company':'1'}, cache:'no-store', redirect:'error', signal
  })
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw Error('Overview unavailable')
  const data:Overview=await response.json()
  const board=data?.board
  if (!Number.isSafeInteger(data?.revision) || !board ||
      ![board.goals,board.efforts,board.tickets,board.sessions,board.attention].every(rows=>
        Array.isArray(rows) && rows.every(row=>typeof row?.id==='string' && typeof row.title==='string')) ||
      !Array.isArray(board.history) || !Array.isArray(data.assignments)) throw Error('Invalid overview')
  const goals=new Set(board.goals.map(g=>g.id))
  const efforts=new Map(board.efforts.map(e=>[e.id,e.goal]))
  const tickets=new Map(board.tickets.map(t=>[t.id,efforts.get(t.effort)]))
  const workers=new Set<string>()
  const assignments:Assignment[]=[]
  for(const worker of data.assignments){
    if(!worker || ![worker.id,worker.name,worker.status,worker.role].every(s=>typeof s==='string' && s) ||
       !goals.has(worker.goal) || workers.has(worker.id)) continue
    workers.add(worker.id)
    // Keep project placement if the linked ticket was removed or moved to a different epic.
    assignments.push({...worker,ticket:worker.ticket && tickets.get(worker.ticket)===worker.goal ? worker.ticket : undefined})
  }
  return {board,assignments,revision:data.revision,...(typeof data.boardRevision==='string'?{boardRevision:data.boardRevision}:{})}
}

export function assignedBoard({board,assignments}:Overview) {
  const people=new Map<string,string[]>()
  for(const {name,role,status,goal,ticket} of assignments){
    for(const key of ticket?[goal,ticket]:[goal]){
      const list=people.get(key) ?? []
      list.push(name+' · '+role+' · '+status)
      people.set(key,list)
    }
  }
  const annotate=<T extends Named>(row:T)=>({...row,assignees:people.get(row.id)})
  return {...board,goals:board.goals.map(annotate),tickets:board.tickets.map(annotate)}
}
