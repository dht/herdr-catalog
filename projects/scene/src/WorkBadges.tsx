import { support, type Person } from './data'

export function supportLabel(team:Person[]) {
  const children=team.reduce((n,p)=>n+(support[p.id]?.subagents.length??0),0)
  const processes=team.reduce((n,p)=>n+(support[p.id]?.background.length??0),0)
  return children+(children===1?' subagent':' subagents')+' · '+
    processes+(processes===1?' background process':' background processes')
}

export function WorkBadges({team}:{team:Person[]}) {
  const children=team.flatMap(p=>support[p.id]?.subagents??[])
  const processes=team.flatMap(p=>support[p.id]?.background??[])
  const label=supportLabel(team)
  const title='Preview · '+label+'\nSubagents · '+(children.join(', ')||'None')+
    '\nBackground · '+(processes.join(', ')||'None')
  return <span className="support" role="img" aria-label={label} title={title}>
    <svg width="13" height="13" viewBox="0 0 16 16" stroke="currentColor" fill="none" strokeWidth="1.6" aria-hidden>
      <circle cx="8" cy="3" r="2"/><path d="M8 5v3M3 11V8h10v3"/><circle cx="3" cy="13" r="2"/><circle cx="13" cy="13" r="2"/>
    </svg>{children.length}
    <svg width="14" height="14" viewBox="0 0 16 16" stroke="currentColor" fill="none" strokeWidth="1.4" aria-hidden>
      <rect x="1" y="2" width="14" height="12" rx="2"/><path d="m4 5 3 3-3 3m4 0h4"/>
    </svg>{processes.length}
  </span>
}
