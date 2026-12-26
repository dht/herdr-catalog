import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import * as model from '../shared/mods/clay-agents/model.js'
import * as spaces from '../shared/mods/clay-spaces/spaces.js'
import {spaceRenames} from '../webkit/mods/clay-spaces/migration.js'

function element() {
  const nodes = [], attrs = {}
  const el = new Proxy({nodes,attrs},{get(o,k) {
    if (k in o) return o[k]
    if (k==='child') return item => { nodes.push(item); return el }
    if (k==='children') return items => { nodes.push(...items); return el }
    if (k==='when') return (test,render) => test ? render(el) : el
    return (...args) => {attrs[k]=args; return el}
  }})
  return el
}
const flatten = n => [n,...(n.nodes ?? []).flatMap(flatten)]

function fixture(mod,overrides={}) {
  const state = new Map([['clay.showCompleted',false]])
  const data = {part:'tree',width:536}
  const host = {
    ...model,...spaces,spaceRenames,View:class{},div:element,h_flex:element,v_flex:element,image:element,svg:element,
    PathBuilder:{fill:element},Background:{linear_gradient:element,stop:element},window:{paint_path:element},
    layout:()=>({children:[{id:'sidebar',size:{px:data.width}}]}),layoutOptions:()=>({}),theme:()=>({}),
    updates:()=>({app:{version:'0.1.21'}}),version:'v7ac0de',
    home:()=>'/home/demo',props:()=>({part:data.part,nativePreview:true}),checking:()=>false,
    terminals:()=>[{address:'t1',state:'live',created_ms:42}],panes:()=>[],focused:()=>({terminal:'t1',pane:'p'}),
    agents:()=>[{address:'t1',space:'s',tab:'tab',app:'codex',pane:'p',program:{name:'Codex',agent:true}}],
    spaces:()=>[{id:'s',folder:'/home/demo/projects',name:'Main',named:true,active:true,tabs:[{id:'tab'}]}],
    setAgentOrder(){},shared:k=>state.get(k),setShared:(k,v)=>state.set(k,v),
    ...overrides,
    localStorage:{getItem:k=>k==='clay.showCompleted'?'false':null},
  }
  const src=readFileSync(new URL('../webkit/mods/'+mod+'/main.js',import.meta.url),'utf8')
    .replace(/^import .*$/gm,'').replace('export default class','return class')
  const View=Function(...Object.keys(host),src)(...Object.values(host))
  const view=new View()
  const render=()=>flatten(view.render({theme:()=>({appearance:'dark'})}))
  const find=(part,id)=>{data.part=part;return render().find(n=>n.attrs?.id?.[0]===id)?.attrs}
  return {view,data,render,find,state}
}

test('WebKit Main and Toolbox use the space row without a completed agent toggle',()=>{
  const {data,render}=fixture('clay-spaces')
  for (data.width of [44,184,185,536]) {
    const nodes=render()
    const buttons=nodes.filter(n=>n.attrs?.id?.[0]?.startsWith('space-'))
    assert.deepEqual(buttons.map(n=>n.attrs.accessibility_label[0]),['Main','Toolbox'])
    assert.ok(!nodes.some(n=>n.attrs?.id?.[0]==='show-completed' || n==='✓'))
  }
})

test('WebKit version fits a thin header above both sidebar launchers, including the 44px rail',()=>{
  const {data,render}=fixture('clay-spaces')
  const details='Herdr 0.1.21 · WebKit UI v7ac0de'
  for (data.width of [44,95,96,185,237,238,536]) {
    const [root]=render()
    const [header,actions]=root.nodes
    assert.deepEqual(header.attrs.id,['webkit-version'])
    assert.deepEqual(header.attrs.h,[14])
    assert.deepEqual(header.attrs.line_height,['14px'])
    assert.deepEqual(header.attrs.tooltip,[details])
    assert.deepEqual(header.attrs.accessibility_label,[details])
    assert.deepEqual(header.nodes,[data.width<96?'v7ac0de':data.width<238?'UI v7ac0de':details])
    assert.deepEqual(actions.nodes.map(action=>action.attrs.id[0]),['open-orchestrator','open-command-center'])
    assert.ok(header.attrs.h[0]+actions.attrs.h[0]+root.attrs.gap[0]*2+36<=116)
  }
})

test('sidebar distinguishes a running host from its hot-reloaded UI',()=>{
  const {view,data,render}=fixture('clay-spaces')
  view.hostBuild='abcd12'
  data.width=216
  const header=render()[0].nodes[0]
  assert.deepEqual(header.nodes,['abcd12 · UI v7ac0de'])
  assert.deepEqual(header.attrs.tooltip,['Herdr 0.1.21 · abcd12 · WebKit UI v7ac0de'])
})

test('old hide preference cannot suppress completions, prune hides only captured agents and restore works',()=>{
  const {view,find}=fixture('clay-agents')
  view.owners={t1:42}
  const finished={owner:'t1',id:'one',name:'first',created_ms:45,kind:'agent',status:'done'}
  view.activity=[finished,{...finished,id:'two',name:'second',parent:'one',created_ms:46,status:'working'}]
  const tree=id=>find('tree','entry-codex:t1:'+id)
  const focus=id=>find('focus','dot-codex:t1:'+id)
  assert.ok(tree('one') && focus('one'))
  find('tree','prune-subagents').on_click[0]()
  assert.ok(!tree('one') && !focus('one'))
  assert.ok(tree('two') && focus('two'))
  view.activity[1].status='done'
  assert.ok(tree('two') && focus('two'))
  find('tree','restore-subagents').on_click[0]()
  assert.ok(tree('one') && focus('one'))
  assert.ok(tree('two') && focus('two'))
})

test('exact local pin labels the Orchestrator and expands every verified child even before agent status arrives',()=>{
  const terminal={address:'t1',state:'live',created_ms:42}
  const pane={terminal:'t1',pane:'p',tab:'tab',program:{key:'codex',name:'Codex',agent:true},title:'Regular title'}
  const {view,state,render,find}=fixture('clay-agents',{
    terminals:()=>[terminal],panes:()=>[pane],agents:()=>[],svg:path=>element().path(path),
    layoutOptions:()=>({helpers:'folded'})
  })
  state.set('clay.orchestrator.pin',JSON.stringify({address:'t1',created_ms:42}))
  view.owners={t1:42}
  view.activity=Array.from({length:18},(_,i)=>({owner:'t1',id:'child'+i,name:'helper'+i,
    created_ms:100+i,kind:'agent',status:i%2?'done':'working',parent:i>0?'child0':null}))
  const count=()=>render().filter(n=>n.attrs?.id?.[0]?.startsWith('entry-codex:')).length
  assert.equal(count(),18)
  assert.ok(render().includes('Orchestrator'))
  assert.ok(render().some(n=>n.attrs?.path?.[0]==='mods/clay-spaces/orchestrator.svg'))
  assert.equal(find('tree','entry-t1').accessibility_label[0].split(' · ')[0],'Orchestrator')
  for(const change of [{created_ms:43},{parent:'t2'},{state:'exited'}]){
    const saved={...terminal}
    Object.assign(terminal,change)
    assert.ok(!render().includes('Orchestrator'))
    if(!change.parent)assert.equal(count(),0)
    delete terminal.parent
    Object.assign(terminal,saved)
  }
  pane.program.key='other'
  assert.ok(!render().includes('Orchestrator'))
  assert.equal(count(),0)
})

test('manual refresh retries without command scans, expands folds, and rejects recycled owner snapshots',async()=>{
  const calls=[],tasks=[]
  let fail=false
  const {view,find,render}=fixture('clay-agents',{
    appHome:()=>'/demo',window:()=>({visible:false}),layoutOptions:()=>({helpers:'folded'}),
    exec:async(_bin,args)=>{
      calls.push(args.at(-1))
      if(fail || args.at(-1)==='--sidebar') throw Error('Timeout')
      return {code:0,stdout:JSON.stringify({owners:{t1:42},rows:[
        {owner:'t1',id:'one',name:'example',kind:'agent',status:'working',created_ms:100}]})}
    }
  })
  const cx={notify(){},spawn(fn){tasks.push(fn(cx))}}
  const refresh=()=>find('tree','refresh-subagents').on_click[0]({},cx)
  view.folds.set('t1',true)
  refresh()
  refresh()
  while(tasks.length)await tasks.shift()
  assert.deepEqual(calls,['--sidebar','--sidebar-fast','--sidebar','--sidebar-fast'])
  assert.ok(find('tree','entry-codex:t1:one'))
  fail=true
  refresh()
  await tasks.shift()
  assert.ok(render().includes('Refresh failed'))
  assert.ok(find('tree','entry-codex:t1:one'))
  view.owners={t1:41}
  assert.equal(find('tree','entry-codex:t1:one'),undefined)
})

test('the narrow Orchestrator shows every verified child, counts work and keeps active branches first',()=>{
  const {view,state,render,find,data}=fixture('clay-agents',{
    panes:()=>[{terminal:'t1',pane:'p',tab:'tab',app:'codex'}]
  })
  data.width=190
  state.set('clay.orchestrator.pin',JSON.stringify({address:'t1',created_ms:42}))
  view.owners={t1:42}
  const rows=Array.from({length:12},(_,i)=>({owner:'t1',id:'child'+i,name:'helper'+i,
    created_ms:100+i,kind:'agent',status:i>=10?'working':'done'}))
  rows[11].parent='child9'
  view.activity=[...rows,{...rows[0],kind:'task',id:'task'},{...rows[0],owner:'t2',id:'unverified'}]
  const count=()=>find('tree','orchestrator-subagents').accessibility_label[0]
  assert.equal(count(),'12 subagents · 2 working')
  const ids=render().map(n=>n.attrs?.id?.[0]).filter(id=>id?.startsWith('entry-codex:'))
  assert.equal(ids.length,13)
  assert.deepEqual(ids.slice(0,3),['entry-codex:t1:child9','entry-codex:t1:child11','entry-codex:t1:child10'])
  assert.ok(find('focus','child-dots-t1').overflow_x_scrollbar)
  for(const row of rows)assert.ok(find('focus','dot-codex:t1:'+row.id))
  find('tree','prune-subagents').on_click[0]()
  assert.equal(count(),'12 subagents · 2 working · 10 pruned')
  assert.ok(find('tree','entry-codex:t1:child11'))
  find('tree','restore-subagents').on_click[0]()
  assert.equal(count(),'12 subagents · 2 working')
})
