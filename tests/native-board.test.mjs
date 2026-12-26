import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import * as board from '../shared/mods/clay-board/board.js'
import * as spaces from '../shared/mods/clay-spaces/spaces.js'
import * as schedule from '../shared/mods/clay-board/schedule.js'
import { weekAt } from '../packages/epic-timeline/src/weeks.ts'

const read = path => readFileSync(new URL((path.startsWith('mods/') ? '../shared/' : '../herdr/') + path, import.meta.url), 'utf8')
const source = read('data/state.json')

test('native ISO labels and clipped periods match the browser, including New Year and a 53rd week', () => {
  const start=Date.UTC(2020,11,24)/86400000
  for(const days of [1,8,20,1200]) {
    for(let d=start-1;d<=start+days;d++)
      assert.deepEqual(schedule.isoWeek(d,start,start+days),weekAt(d,start,start+days))
  }
  assert.equal(schedule.isoWeek(NaN,NaN,NaN),null)
})

// GPUI has no Node renderer. Simulate native primitives while running the board and timeline render/click handlers.
function element() {
  const nodes=[], props={}
  let attached=false
  const attach=value=>{value?.attachOnce?.(); nodes.push(value)}
  const view=new Proxy({nodes,props}, {get(obj,k){
    if(k in obj) return obj[k]
    if(attached) throw Error('Element already added to a parent')
    if(k==='attachOnce') return ()=>{attached=true}
    if(k==='child') return v=>{attach(v); return view}
    if(k==='children') return values=>{values.forEach(attach); return view}
    if(k==='when') return (ok,add)=>ok ? add(view) : view
    return (...args)=>{props[k]=args;return view}
  }})
  return view
}
const Scrollbar={vertical:target=>element().vertical(target)}
const walk = node => [node,...(node.nodes??[]).flatMap(walk)]
const paints={
  PathBuilder:{fill:element},
  Background:{linear_gradient:(angle,from,to)=>({angle,from,to}),stop:(color,at)=>({color,at})},
  window:{paint_path:(path,paint)=>element().gradient(paint)}
}
const dark={theme:()=>({appearance:'dark'})}
const find = (view,id) => walk(view.render(dark)).find(n=>n.props?.id?.[0]===id)

test('native launchers, WebKit tab reuse, project actions, palette and week navigation', async () => {
  const calls=[], tasks=[], tabs=[], panes=[]
  const sceneCalls=[]
  let sceneStatus='stopped', nativePreview=false, width=536, machine=''
  const preferences=new Map(), sharedState=new Map()
  let part='sidebar'
  const cx={notify(){},open_url:url=>calls.push(url),timer:{every(){}},spawn(fn){tasks.push(fn(this))}}
  const host={...board,...schedule,Scrollbar,...spaces,...paints,View:class {},div:element,h_flex:element,v_flex:element,
    svg:path=>element().path(path),checking:()=>false,props:()=>({part,nativePreview}),theme:()=>({}),layout:()=>({children:[{id:'sidebar',size:{px:width}}]}),notify:msg=>calls.push(msg),
    agents:()=>[],terminals:()=>[],spaces:()=>[{id:'local',name:'Meta',machine,folder:'/tmp/projects',named:true,active:true,tabs}],
    home:()=>'/tmp',panes:()=>panes,run:(...args)=>calls.push(args),shared:key=>sharedState.get(key),setShared:(key,value)=>sharedState.set(key,value),
    localStorage:{getItem:key=>preferences.get(key)??null,setItem:(key,value)=>preferences.set(key,value)},
    readTextFile:async()=>source, appHome:()=>'/tmp',
    exec:async (_bin,args)=>{
      const action=args.at(-1)
      sceneCalls.push(action)
      return {code:0,stdout:action==='start'?(sceneStatus==='occupied'?'occupied':'running'):action==='stop'?'stopped':sceneStatus}
    },
  }
  const load=path=>Function(...Object.keys(host),read('mods/'+path+'.js')
    .replace(/^import .*$/gm,'').replace(/export (default )?(class|function) /,'return $2 '))(...Object.values(host))
  host.gantt=load('clay-board/gantt')
  const Board=load('clay-board/main'), Spaces=load('clay-spaces/main')
  const click=(v,id)=>find(v,id).props.on_click[0]({},cx)
  const launcher=new Spaces()
  assert.deepEqual(find(launcher,'show-completed').props.aria_selected,[true])
  click(launcher,'show-completed')
  assert.equal(sharedState.get('clay.showCompleted'),false)
  sharedState.clear()
  const reopened=new Spaces()
  assert.deepEqual(find(reopened,'show-completed').props.aria_selected,[false])
  click(reopened,'show-completed')
  assert.equal(preferences.get('clay.showCompleted'),'true')
  assert.equal(find(launcher,'open-inbox'),undefined)
  for(const name of ['Gantt','Epics']){
    const id='open-'+name.toLowerCase()
    tabs.push({name,panes:1,id:'shell-'+name})
    click(launcher,id)
    assert.deepEqual(calls.pop(),['tab.new',{name,mod:'clay-board',props:{part:name==='Epics'?'Goals':name}}])
    tabs.push({name,panes:1,id:name})
    panes.push({tab:name,mod:'clay-board'})
    click(launcher,id)
    assert.deepEqual(calls.pop(),['tab.select',{id:name}])
  }
  nativePreview=true
  for(width of [44,95,96,144,229,230,259,260,280,340,440,536,720]) {
    const actions=walk(launcher.render(dark)).filter(n=>n.props?.id?.[0]?.startsWith('open-'))
    assert.deepEqual(actions.map(n=>n.props.id[0]),['open-orchestrator','open-command-center'])
    for(const [i,name] of ['Orchestrator','Command Center'].entries()) {
      const action=actions[i]
      assert.equal(action.props.accessibility_label[0],name)
      assert.equal(walk(action).includes(name),width>=230)
      assert.equal(action.props.h[0],width<96?28.5:60)
      if(width>=96)assert.ok(action.props.flex_1)
      assert.equal(action.props.flex_grow,undefined)
    }
    assert.equal(actions[1].nodes[0].props.path[0],'mods/clay-spaces/company.svg')
    assert.match(actions[1].props.tooltip[0],/Command Center/)
    assert.ok(actions[0].nodes[0].props.gradient)
    assert.deepEqual(actions[0].props.border,[1])
    assert.equal(actions[1].props.border,undefined)
    assert.ok(actions.slice(1).every(action=>!action.nodes[0].props.gradient))
  }
  click(launcher,'open-orchestrator')
  assert.match(calls.pop().title,/Select a local Codex session/)
  const id='open-command-center'
  const mod='local-company'
  tabs.push({name:'Company',id:'split',panes:2})
  panes.push({tab:'split',mod})
  const count=calls.length
  click(launcher,id)
  click(launcher,id)
  assert.deepEqual(calls.splice(count),[['tab.new',{name:'Command Center',mod}]])
  tabs.push({name:'Renamed',id:mod,panes:1,active:true})
  panes.push({tab:mod,mod})
  assert.deepEqual(find(launcher,id).props.aria_selected,[true])
  click(launcher,id)
  assert.deepEqual(calls.pop(),['tab.select',{id:mod}])
  machine='remote'
  click(launcher,id)
  assert.match(calls.pop().title,/local space/)
  machine=''
  const webkit=new Board()
  webkit.init({},cx)
  await Promise.all(tasks)
  assert.deepEqual(sceneCalls,[])
  for(const id of ['scene-tab','scene-server','scene-list','view-Scenes','view-OpenUI','sync'])
    assert.equal(find(webkit,id),undefined)
  const needs=webkit.board.tickets.find(t=>t.status==='blocked')
  const [goal,effort]=webkit.board.path(needs.id)
  click(webkit,'projects-blocked')
  assert.ok(walk(find(webkit,'next-'+goal)).includes(needs.next))
  click(webkit,'next-'+goal)
  assert.ok(find(webkit,'toggle-'+effort))
  assert.ok(find(webkit,'toggle-'+needs.id))
  assert.ok(walk(webkit.render()).includes('Done when · '+needs.doneWhen))
  click(webkit,'projects-active')
  assert.equal(find(webkit,'toggle-'+needs.id),undefined)
  click(webkit,'projects-all')
  assert.ok(find(webkit,'toggle-'+needs.id))
  nativePreview=false
  const palette=JSON.parse(read('mods/clay-board/mod.json')).palette
  assert.deepEqual(palette.map(p=>[p.command,p.args.mod,p.args.props.part]),
    [['tab.new','clay-board','Goals'],['tab.new','clay-board','Gantt']])
  for(part of ['sidebar','Goals','Gantt']){
    const view=new Board()
    view.init({},cx)
    await Promise.all(tasks)
    for(const id of ['new-Goals','new-Gantt','choose-Goals','choose-Attention','choose-Gantt'])
      assert.equal(find(view,id),undefined)
    if(part==='sidebar'||part==='Goals'){
      const checkArrow = direction => {
        const row = find(view,'toggle-clay')
        const [slot, label] = row.nodes
        assert.ok(row.props.items_start)
        assert.ok(slot.props.flex_none && slot.props.items_center && slot.props.justify_center)
        assert.equal(slot.props.size[0],18)
        assert.equal(label.props.line_height[0],'18px')
        assert.ok(label.props.whitespace_normal)
        assert.equal(slot.nodes[0].props.path[0],'mods/workspace-chrome/chevron-'+direction+'.svg')
        assert.equal(slot.nodes[0].props.size[0],14)
      }
      checkArrow('right')
      click(view,'toggle-clay')
      checkArrow('down')
      click(view,'toggle-clay')
      checkArrow('right')
      if(part==='sidebar'){
        const toolbar=walk(view.render()).find(n=>n.nodes?.some(child=>child.props?.id?.[0]==='view-Scenes'))
        assert.ok(toolbar)
        assert.equal(find(view,'view-OpenUI'),undefined)
        const server=()=>find(view,'scene-server')
        assert.deepEqual(server().nodes,['Start'])
        view.scenes('status',cx)
        const start=server().props.on_click[0]
        start({},cx)
        start({},cx)
        assert.equal(server().props.on_click,undefined)
        await Promise.all(tasks)
        assert.equal(sceneCalls.filter(action=>action==='start').length,1)
        assert.deepEqual(server().nodes,['Stop'])
        click(view,'scene-server')
        await Promise.all(tasks)
        assert.deepEqual(server().nodes,['Start'])
        for (sceneStatus of ['occupied','busy']) {
          view.scenes('status',cx)
          await Promise.all(tasks)
          assert.equal(server().props.on_click,undefined)
        }
        assert.equal(find(view,'scene-tab'),undefined)
        click(view,'view-Scenes')
        assert.equal(calls.pop(),'http://localhost:5173/?view=scenes')
        click(view,'scene-list')
        for (const name of ['City','Orbit','Decision Flow','Solstice']) assert.equal(find(view,'view-'+name),undefined)
        click(view,'view-Agent Studio')
        assert.equal(calls.pop(),'http://localhost:5173/?view=studio')
        click(view,'view-Company')
        assert.equal(calls.pop(),'http://localhost:5173/?view=company')
        assert.equal(find(view,'view-Gantt'),undefined)
      }
    } else if(part==='Gantt'){
      const list=find(view,'gantt-list')
      const rails=walk(view.render()).filter(node=>node.props?.vertical?.[0]==='gantt-list')
      assert.ok(list.props.overflow_y_scroll && list.props.pr[0]>=12)
      assert.equal(rails.length,1)
      assert.equal(rails[0].props.mode[0],'always')
      const label=()=>find(view,'week-focus').nodes[0]
      const plan=schedule.schedule(view.board)
      const bands=walk(view.render()).filter(n=>n.props?.id?.[0]?.startsWith('week-band-'))
      assert.ok(bands.length>1)
      assert.equal(bands.filter(n=>n.props.aria_selected[0]).length,1)
      assert.ok(find(view,'week-previous').props.on_click)
      const before=label()
      click(view,'week-next')
      assert.notEqual(label(),before)
      click(view,'week-previous')
      assert.equal(label(),before)
      click(view,bands.at(-1).props.id[0])
      assert.ok(find(view,'week-next').props.on_click)
      const chevron=()=>walk(find(view,'timeline-clay')).find(n=>n.props?.path).props.path[0]
      assert.match(chevron(),/chevron-down/)
      click(view,'timeline-clay')
      assert.match(chevron(),/chevron-right/)
      assert.equal(find(view,'timeline-clay-ui'),undefined)
      click(view,'filter-blocked')
      assert.ok(find(view,'timeline-inbox'))
      assert.ok(plan.count>7)
      assert.equal(find(view,'gantt-web'),undefined)
    }
  }
})

const day = iso => Date.parse(iso + 'T00:00:00Z') / 86400000
const fixture = {
  goals:[{id:'epic', title:'Epic'}],
  efforts:[{id:'work',title:'Work',goal:'epic'}],
  tickets:['left','right','outside','unknown'].map(id=>({
    id, title:id, effort:'work', phases:['A','B','C'], status:'active'
  })),
  history:[
    {at:'2026-07-01',added:['outside']},
    {at:'2026-12-13',added:['left']},
    {at:'2027-01-17',added:['right']}
  ]
}
function timeline(data, focus) {
  const host={...schedule,Scrollbar,div:element,h_flex:element,v_flex:element,svg:path=>element().path(path)}
  const gantt=Function(...Object.keys(host),read('mods/clay-board/gantt.js')
    .replace(/^import .*$/gm,'').replace('export function gantt','return function gantt'))(...Object.values(host))
  const ui={focus,folded:new Set(),selection:'',filter:'all'}
  const view={render:()=>gantt({},data,ui)}
  const get=id=>find(view,id)
  return {
    ui, get,
    click:id=>get(id).props.on_click[0]({},{notify(){}}),
    label:()=>get('week-focus').nodes[0],
    bands:()=>walk(view.render()).filter(n=>n.props?.id?.[0]?.startsWith('week-band-')),
    bar:id=>get('timeline-'+id).nodes[1].nodes.slice(1)
  }
}

test('native calendar stays centered beyond ticket dates and across ISO years', () => {
  const d=day('2026-12-28')
  assert.equal(schedule.calendarDay(new Date(2026,11,28,23,59)),d)
  const {click,label,bands,get,ui}=timeline(fixture,d+4)
  assert.equal(label(),'W53 · 2026')
  assert.deepEqual(bands().map(b=>b.props.id[0]),[-14,-7,0,7,14].map(n=>'week-band-'+(d+n)))
  assert.ok(bands()[2].props.aria_selected[0])
  assert.equal(get('monday-'+(d+7)).nodes[0],'Jan 4')
  click('week-next')
  assert.equal(label(),'W01 · 2027')
  click('week-previous')
  assert.equal(label(),'W53 · 2026')
  click('week-next-year')
  assert.equal(label(),'W52 · 2027')
  click('week-next-year')
  assert.equal(label(),'W52 · 2028')
  click('week-previous-year')
  assert.equal(label(),'W52 · 2027')
  click('week-fit')
  assert.equal(label(),'W27 · 2026')
  assert.ok(get('week-fit').props.aria_selected[0])
  click('week-previous')
  assert.equal(label(),'W26 · 2026')
  assert.equal(ui.fit,false)
  click('week-today')
  assert.equal(ui.focus,undefined)
  const today=schedule.calendarDay()
  const week=schedule.isoWeek(today,today-7,today+7)
  assert.equal(label(),week.label+' · '+week.year)
})

test('native calendar allows navigation even with no work, missing dates or an empty filter', () => {
  for (const data of [{goals:[],efforts:[],tickets:[]},{...fixture,history:[]},fixture]) {
    const {click,get,bands,label}=timeline(data,day('2026-12-28'))
    if(data===fixture) click('filter-blocked')
    if(data.tickets.length && !data.history.length)
      assert.ok(walk(get('timeline-left')).includes('Unscheduled'))
    assert.equal(get('week-fit').props.on_click,undefined)
    click('week-next')
    assert.equal(label(),'W01 · 2027')
    click('week-next-year')
    assert.equal(label(),'W01 · 2028')
    assert.equal(bands().length,5)
  }
})

test('native time axis clips phases and summary bars at both ends without rescheduling', () => {
  const plan=schedule.schedule(fixture)
  const {bar,click}=timeline(fixture,day('2026-12-28'))
  assert.deepEqual(bar('left').map(n=>n.props.tooltip[0]),['B · open · Est. Dec 14','C · open · Est. Dec 15'])
  assert.equal(bar('right').length,2)
  assert.equal(bar('right')[0].props.w[0],(3400/35)+'%')
  assert.equal(bar('right')[1].props.tooltip[0],'A · active · Est. Jan 17')
  assert.equal(bar('right')[1].props.w[0],(100/35)+'%')
  for(const id of ['epic','work']) assert.deepEqual(bar(id).map(n=>n.props.w[0]),['100%'])
  assert.equal(bar('outside').length,0)
  click('week-fit')
  assert.equal(bar('outside').filter(n=>n.props.tooltip).length,3)
  assert.deepEqual(schedule.schedule(fixture),plan)
})

test('native fit covers decades in bounded Monday-aligned intervals', () => {
  const plan={start:day('1999-12-31'),end:day('2050-01-01')}
  const view=schedule.weekWindow(plan,{fit:true})
  assert.ok(view.bands.length<=7)
  assert.equal(view.start,day('1999-12-27'))
  assert.equal(view.end,day('2050-01-03'))
  assert.equal(view.bands.at(-1).end,view.end)
  assert.equal(view.bands.reduce((n,b)=>n+b.end-b.start,0),view.total)
  assert.ok(view.bands.every(b=>(b.end-b.start)%7===0))
  assert.equal(schedule.weekWindow(plan,{focus:day('2077-01-01')}).total,35)
})

test('WebKit opens Company once per launch after local restoration, including with a reloaded sidebar', async () => {
  const calls=[], storage=new Map(), data=new Map([['layout','clay']])
  const space={id:'this',active:true,machine:null,name:'Home',folder:'/tmp/projects',
    tabs:[{name:'Shell',id:'shell',active:true,panes:1}]}
  // A restored split cannot host the native city. Startup and Command Center
  // both need one unsplit Company tab.
  space.tabs.push({name:'Company',id:'split',panes:2})
  const panes=[{tab:'split',mod:'local-company'}]
  let tag='101.22.33', state='loading', nativePreview=true, checking=false
  const host={...spaces, ...paints, View:class {}, div:element, h_flex:element, v_flex:element, svg:element,
    checking:()=>checking,props:()=>({nativePreview}),theme:()=>({}),layout:()=>({}),home:()=>'/tmp',
    shared:k=>data.get(k),setShared:(k,v)=>data.set(k,v),
    localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},
    appHome:()=>'/tmp',readTextFile:async()=>null,agents:()=>[],terminals:()=>[],spaces:()=>[space],
    machines:()=>[{name:null,layout:state}],panes:()=>panes,run:(...args)=>calls.push(args),
    exec:async (cmd,args)=>{
      assert.equal(cmd,'/usr/bin/printenv')
      assert.deepEqual(args,['HERDR_WEBKIT_LAUNCH'])
      return {code:tag?0:1,stdout:tag+'\n'}
    }}
  const mount=async()=>{
    const tasks=[]
    const Launcher=Function(...Object.keys(host),read('mods/clay-spaces/main.js')
      .replace(/^import .*$/gm,'').replace('export default class ','return class '))(...Object.values(host))
    const instance=new Launcher()
    instance.init({},{spawn(fn){tasks.push(fn(this))},timer:{every(){}},notify(){}})
    await Promise.all(tasks)
    instance.render(dark)
    return instance
  }
  const view=await mount()
  assert.deepEqual(calls,[])
  space.active=false
  state='ready'
  view.render(dark)
  assert.deepEqual(calls,[])
  space.active=true
  view.render(dark)
  view.render(dark)
  await mount()
  assert.deepEqual(calls.splice(0),[['tab.new',{name:'Command Center',mod:'local-company'}]])
  space.tabs.push({name:'Renamed',id:'city',panes:1})
  panes.push({tab:'city',mod:'local-company'})
  tag='102.22.33'
  await mount()
  assert.deepEqual(calls.splice(0),[['tab.select',{id:'city'}]])
  assert.equal(space.tabs[0].id,'shell')
  tag='103.22.33'
  space.machine='remote'
  const remote=await mount()
  space.machine=null
  remote.render(dark)
  await mount()
  tag='104.22.33'
  checking=true
  await mount()
  checking=false
  nativePreview=false
  await mount()
  nativePreview=true
  data.set('layout','other')
  await mount()
  data.set('layout','clay')
  tag='invalid'
  await mount()
  tag=''
  await mount()
  assert.deepEqual(calls,[])
})

test('Orchestrator keeps a soft outlined gradient and readable text while focused in both themes', () => {
  const host={...spaces,...paints,View:class {},div:element,h_flex:element,v_flex:element,svg:element,
    props:()=>({nativePreview:true}),theme:()=>({}),layout:()=>({}),home:()=>'/tmp',
    shared:()=>null,checking:()=>true,localStorage:{getItem:()=>null},
    agents:()=>[{address:'t1',space:'s',pane:'p',app:'codex',focused:true}],
    terminals:()=>[{address:'t1',state:'live',created_ms:10}],
    spaces:()=>[{id:'s',name:'Home',folder:'/tmp/projects',active:true,tabs:[]}]}
  const Launcher=Function(...Object.keys(host),read('mods/clay-spaces/main.js')
    .replace(/^import .*$/gm,'').replace('export default class ','return class '))(...Object.values(host))
  const view=new Launcher()
  view.config={orchestrator:{address:'t1',created_ms:10}}
  function luminance(hex){
    const [r,g,b]=hex.slice(1).match(/../g).map(c=>parseInt(c,16)/255)
      .map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
    return .2126*r+.7152*g+.0722*b
  }
  for(const appearance of ['dark','light']){
    const action=walk(view.render({theme:()=>({appearance})})).find(n=>n.props?.id?.[0]==='open-orchestrator')
    assert.match(action.props.tooltip[0],/^Focus Orchestrator/)
    assert.equal(action.props.aria_selected,undefined)
    const [edge]=action.props.border_color
    const [wash,icon]=action.nodes
    const [gradient]=wash.props.gradient
    const [ink]=action.props.text_color
    assert.equal(icon.props.text_color[0],ink)
    const fills=[action.props.bg[0],...['hover','active'].map(key=>action.props[key][0](element()).props.bg[0])]
    assert.equal(new Set(fills).size,3)
    function contrast(first,second){
      const [a,b]=[luminance(first),luminance(second)]
      return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)
    }
    assert.notEqual(gradient.from,fills[0])
    assert.ok(contrast(gradient.from,fills[0])<1.25)
    for(const color of [gradient.from,...fills]){
      assert.ok(contrast(color,ink)>=4.5,appearance+' ink on '+color)
      assert.ok(contrast(color,edge)>=3,appearance+' outline on '+color)
    }
  }
})

test('Orchestrator focuses the pinned local session and can rebind or clear without changing history', () => {
  const calls=[], storage=new Map()
  const people=[{address:'t1',space:'s',pane:'p',app:'codex'}, {address:'t2',space:'s',pane:'q',app:'codex',focused:true}]
  const terms=people.map((a,i)=>({address:a.address,created_ms:i+10,state:'live'}))
  const host={View:class {}, agents:()=>people, terminals:()=>terms, spaces:()=>[{id:'s'}],
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},setShared:()=>{},
    run:(...args)=>calls.push(args),notify:()=>{}}
  const Launcher=Function(...Object.keys(host),read('mods/clay-spaces/main.js')
    .replace(/^import .*$/gm,'').replace('export default class ','return class '))(...Object.values(host))
  const view=new Launcher()
  view.config={orchestrator:{address:'t1',created_ms:10}}
  const click=modifiers=>view.orchestrate({modifiers},{notify(){}})
  click({})
  click({shift:true})
  click({})
  assert.equal(new Launcher().lead().target.agent.address,'t2')
  terms[1].created_ms++
  assert.equal(view.lead().target,undefined)
  click({alt:true})
  assert.equal(view.lead().target,undefined)
  assert.deepEqual(calls,[['pane.focus',{terminal:'t1'}],['pane.focus',{terminal:'t2'}]])
})
