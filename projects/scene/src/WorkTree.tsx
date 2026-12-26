import { useMemo, useRef } from 'react'
import { mount } from './mount'
import { useOverview } from './useOverview'
import type { Overview } from './companyOverview'
import example from '../../../herdr/data/state.example.json'
import './company.css'
import './workTree.css'

type Row = {
  id:string
  kind:'Site'|'Milestone'|'Ticket'|'Agent'
  title:string
  status:string
  agents:number
  children:Row[]
  progress?:string
  completedPhases?:number
}

function count(n:number,label:string) {
  return n+' '+label+(n===1?'':'s')
}

function grouped<T>(items:T[], key:(item:T)=>string) {
  const groups=new Map<string,T[]>()
  for(const item of items){
    const id=key(item)
    if(!groups.has(id))groups.set(id,[])
    groups.get(id)!.push(item)
  }
  return (id:string)=>groups.get(id)??[]
}

// Match the milestone status rules used when importing tickets into sites.
function group(kind:'Site'|'Milestone',item:{id:string;title:string},work:Row[],direct:Row[]=[]):Row {
  const done=work.filter(row=>row.status==='done').length
  const status=done && done===work.length?'done':work.some(row=>row.status==='blocked')?'blocked':
    work.some(row=>row.status!=='open'||(row.completedPhases??0)>0)?'active':'open'
  return {id:item.id,title:item.title,kind,status,children:[...work,...direct],
    agents:direct.length+work.reduce((n,row)=>n+row.agents,0),
    progress:done+'/'+count(work.length,kind==='Site'?'milestone':'ticket')+' done'}
}

function sites({board,assignments}:Overview) {
  const milestones=grouped(board.efforts,e=>e.goal)
  const tickets=grouped(board.tickets,t=>t.effort)
  const attached=grouped(assignments,w=>w.ticket?'ticket:'+w.ticket:'site:'+w.goal)
  const agents=(key:string):Row[]=>attached(key).map(w=>({
    id:w.id,kind:'Agent',title:w.name+' · '+w.role,status:w.status,agents:1,children:[]
  }))
  return board.goals.map(site=>group('Site',site,milestones(site.id).map(milestone=>
    group('Milestone',milestone,tickets(milestone.id).map((ticket):Row=>{
      const children=agents('ticket:'+ticket.id)
      return {id:ticket.id,title:ticket.title,kind:'Ticket',agents:children.length,children,
        status:ticket.status,completedPhases:ticket.completedPhases}
    }))
  ),agents('site:'+site.id)))
}

function Branch({row}:{row:Row}) {
  const label=<>
    <span className="wt-kind">{row.kind}</span>
    <span className="wt-name">{row.title}</span>
    {row.kind!=='Agent'&&<span className="wt-count">
      {row.progress && row.progress+' · '}{count(row.agents,'agent')}
    </span>}
    <span className="wt-status" data-status={row.status}>{row.status}</span>
  </>
  return <li data-kind={row.kind}>
    {row.children.length?<details>
      <summary className="wt-row">{label}</summary>
      <ul>{row.children.map(child=><Branch key={child.kind+child.id} row={child}/>)}</ul>
    </details>:<div className="wt-row">{label}</div>}
  </li>
}

function WorkTree() {
  const {overview,notice}=useOverview()
  // The shared hook starts on a bundled example. Wait for the server projection.
  const rows=useMemo(()=>overview.board===example?null:sites(overview),[overview])
  const tree=useRef<HTMLUListElement>(null)
  function reveal(open:boolean){
    tree.current?.querySelectorAll('details').forEach(node=>{node.open=open})
  }
  return <main className="company wt">
    <h1>Work tree</h1>
    {!rows?<p role="status">{notice?'Work tree unavailable. Retrying…':'Loading work tree…'}</p>:<>
      {notice}
      <header>
        <p>{overview.board.sample&&<strong>Sample board · </strong>}
          {count(rows.length,'site')} · {count(overview.board.efforts.length,'milestone')} · {count(overview.board.tickets.length,'ticket')} · {count(overview.assignments.length,'agent')}
        </p>
        {rows.length>0&&<div>
          <button type="button" onClick={()=>reveal(true)}>Expand all</button>
          <button type="button" onClick={()=>reveal(false)}>Collapse all</button>
        </div>}
      </header>
      <ul ref={tree} aria-label="Sites">{rows.map(row=><Branch key={row.id} row={row}/>)}</ul>
      {!rows.length&&<p>No sites yet.</p>}
    </>}
  </main>
}

mount(<WorkTree/>)
