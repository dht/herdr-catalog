export const kinds = ['Agent', 'Task', 'Decision'] as const
export type Kind = typeof kinds[number]
export type Step = { id: string; title: string; kind: Kind; brief: string; position:{x:number;y:number} }
export type Route = {source:string;target:string;label:string}
export type Graph = {id:string;name:string;nodes:Step[];edges:Route[]}
export type Library = {active:string;graphs:Graph[]}

export const storageKey = 'clay.agent-studio.v1'
export const sample: Graph = {
  id:'launch',name:'Release team',
  nodes:[
    {id:'lead',kind:'Agent',title:'Coordinator',brief:'Define a safe release and delegate the checks.',position:{x:0,y:124}},
    {id:'qa',kind:'Agent',title:'QA engineer',brief:'Reproduce the change and flag regressions.',position:{x:292,y:0}},
    {id:'risk',kind:'Agent',title:'Risk reviewer',brief:'Review the impact and the rollback plan.',position:{x:292,y:248}},
    {id:'gate',kind:'Decision',title:'Ready to ship?',brief:'Require passing checks and a clear rollback path.',position:{x:584,y:124}},
    {id:'pilot',kind:'Task',title:'Pilot release',brief:'Prepare a limited rollout for approval.',position:{x:878,y:0}},
    {id:'revise',kind:'Task',title:'Fix blockers',brief:'Send unresolved issues back to engineering.',position:{x:878,y:248}},
  ],
  edges:[
    {source:'lead',target:'qa',label:'Test'}, {source:'lead',target:'risk',label:'Review'},
    {source:'qa',target:'gate',label:'Results'}, {source:'risk',target:'gate',label:'Risks'},
    {source:'gate',target:'pilot',label:'Yes'}, {source:'gate',target:'revise',label:'No'},
  ],
}

export function link(graph:Graph, source:string, target:string):Graph {
  if (!canLink(graph,source,target)) return graph
  return {...graph,edges:[...graph.edges,{source,target,label:''}]}
}
export function canLink(graph:Graph, source:string, target:string) {
  return source!==target && graph.nodes.some(n=>n.id===source) && graph.nodes.some(n=>n.id===target)
    && !graph.edges.some(e=>e.source===source && e.target===target)
}
export function removeStep(graph:Graph,id:string):Graph {
  return {...graph,nodes:graph.nodes.filter(n=>n.id!==id),edges:graph.edges.filter(e=>e.source!==id && e.target!==id)}
}
export function destinations(graph:Graph, source:string) {
  return graph.edges.filter(e=>e.source===source).map(edge=>({edge,step:graph.nodes.find(n=>n.id===edge.target)!}))
}
export function routeRequest(graph:Graph, current:Step) {
  return {current:[current.kind,current.title,current.brief].join(' · '),
    options:destinations(graph,current.id).map(({edge,step})=>({
      id:step.id,label:[edge.label,step.kind,step.title].filter(Boolean).join(' · '),
    }))}
}

const validId = (id:string) => typeof id==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id)
const text = (value:string, max:number) => typeof value==='string' && value.length<=max
function validGraph(g:Graph) {
  if(!g || !validId(g.id) || !text(g.name,80) || !Array.isArray(g.nodes) || !Array.isArray(g.edges)) return false
  const ids = new Set(g.nodes.map(n=>n.id))
  return ids.size===g.nodes.length && g.nodes.every(n=>validId(n.id) && kinds.includes(n.kind) && text(n.title,80)
    && text(n.brief,1600) && Number.isFinite(n.position.x) && Number.isFinite(n.position.y))
    && new Set(g.edges.map(e=>e.source+':'+e.target)).size===g.edges.length
    && g.edges.every(e=>ids.has(e.source) && ids.has(e.target) && e.source!==e.target && text(e.label,60))
}
export function restore(raw:string|null):Library {
  if (raw===null) return {active:sample.id,graphs:[sample]}
  const lib:Library = JSON.parse(raw)
  if (!Array.isArray(lib.graphs) || !lib.graphs.every(validGraph)
      || !lib.graphs.some(g=>g.id===lib.active) || new Set(lib.graphs.map(g=>g.id)).size!==lib.graphs.length)
    throw Error('Cannot restore saved flows')
  return lib
}
