import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const code = readFileSync(new URL('../webkit/mods/clay-tabs/main.js',import.meta.url),'utf8')
  .replace(/^import .*$/gm,'').replace('export function tabStrip','function tabStrip')
  .replace('export default class Tabs','return class Tabs')
const icon = 'mods/clay-spaces/orchestrator.svg'
function element() {
  const children = [], attrs = {}
  const view = new Proxy({nodes:children,attrs},{get(o,k){
    if (k in o) return o[k]
    if (k === 'child') return child => {children.push(child);return view}
    if (k === 'children') return list => {children.push(...list);return view}
    if (k === 'when') return (condition,render) => condition ? render(view) : view
    if (k === 'on_mouse_down') return (button,handler) => {attrs[button]=handler;return view}
    return (...args) => {attrs[k]=args;return view}
  }})
  return view
}
const flatten = e => [e,...(e.nodes ?? []).flatMap(flatten)]
function fixture({hidden=false,zoom=1}={}) {
  const pin={address:'t9',created_ms:450}
  const live={...pin,state:'live'}
  const pinned={id:'main',name:'Work',active:true,status:'working',zoomed:true,index:1}
  const other={id:'other',name:'Orchestrator',named:true,status:'working',index:2}
  const space={active:true,id:'tools',tabs:[pinned,other]}
  const agent={key:'codex',agent:true,icon:'codex.svg',name:'Codex'}
  const panes=[
    {tab:'main',terminal:'t7',program:agent,title:'Unrelated split'},
    {tab:'main',terminal:'t9',program:agent,title:'Private title'},
    {tab:'other',terminal:'t8',program:agent,title:'Ordinary tab'},
  ]
  const calls = []
  const data={'clay.orchestrator.pin':JSON.stringify(pin)}
  const host={
    Button:{new:id=>element().id(id)},toggleSidebar(){},
    View:class {},h_flex:element,v_flex:element,div:element,svg:path=>element().path(path),image:path=>element().path(path),
    PathBuilder:{fill:element},SIDEBAR:{id:'sidebar'},ScrollHandle:{new:()=>({scroll_to_item(){}})},
    spaces:()=>[space],panes:()=>panes,terminals:()=>[live],checking:()=>true,
    run:(...cmd)=>calls.push(cmd),openOverlay:o=>calls.push(o),props:()=>({nativePreview:true,panelButtons:false}),
    findNode:(_,id)=>id==='sidebar'?{hidden,size:{px:400}}:null,rememberWidth(){},sidebarMode:()=>'',layout:()=>({}),window:()=>({}),
    settings:()=>({zoom}),theme:()=>({}),shared:key=>data[key],
  }
  const cx={timer:{after:()=>({})},stop_propagation(){}}
  const Tabs=Function(...Object.keys(host),code)(...Object.values(host))
  const view=new Tabs()
  view.init({},cx)
  const find=id=>flatten(view.render(cx)).find(n=>n.attrs?.id?.[0]===id)
  return {view,find,cx,calls,live,pinned,other,data,space,panes}
}

test('only the verified Orchestrator gets a single icon in the strip and overflow',()=>{
  const {view,find,pinned,other}=fixture()
  for(const status of ['working','blocked','done','idle']){
    pinned.status=status
    for (const width of [130,750]) {
      view.rowWidth=width
      const tab=find('tab-main')
      assert.deepEqual(tab.attrs.tooltip,['Orchestrator'])
      assert.deepEqual(tab.attrs.accessibility_label,['Orchestrator'])
      assert.equal(tab.nodes.length,1)
      assert.deepEqual(tab.nodes[0].attrs.path,[icon])
    }
  }
  pinned.active=false
  other.active=true
  assert.deepEqual(find('tab-main').nodes[0].attrs.path,[icon])
  const normal=flatten(find('tab-other'))
  assert.ok(normal.includes('Orchestrator'))
  assert.ok(normal.some(n=>n.attrs?.spin))
  view.menu={ids:['main','other'],at:0}
  assert.deepEqual(find('hidden-tab-main').nodes[0].attrs.path,[icon])
  assert.equal(find('hidden-tab-main').nodes.length,1)
})

test('stale, invalid, cleared and child pins leave ordinary tab content intact',()=>{
  for(const patch of [{created_ms:451},{state:'exited'},{parent:'t1'}]){
    const {live,find}=fixture()
    Object.assign(live,patch)
    assert.ok(flatten(find('tab-main')).includes('Unrelated split'))
  }
  for(const key of ['',null,'null','{','{}']){
    const {data,find}=fixture()
    data['clay.orchestrator.pin']=key
    assert.ok(flatten(find('tab-main')).includes('Unrelated split'))
  }
})

test('Orchestrator remains selectable, draggable and accessible to the tab context menu',()=>{
  const {find,calls,cx}=fixture()
  const tab=find('tab-main').attrs
  tab.left({click_count:1},cx)
  tab.on_mouse_up[1]()
  tab.left({click_count:1},cx)
  find('tab-other').attrs.on_mouse_up[1]()
  tab.right({},cx)
  assert.deepEqual(calls.slice(0,2),[['tab.select',{id:'main'}],['tab.move',{id:'main',index:2}]])
  assert.deepEqual(calls[2].props.target,{id:'main',space:'tools'})
})

test('moving the version to the sidebar leaves the tab strip available to its controls',()=>{
  for (const hidden of [false,true]) {
    const {find,view}=fixture({hidden,zoom:1.5})
    view.rowWidth=750
    assert.equal(find('webkit-version'),undefined)
    assert.equal(Boolean(find('restore-sidebar')),hidden)
    assert.ok(find('tab-web') && find('tab-sqlite') && find('tab-company'))
    view.rowWidth=350
    assert.equal(find('webkit-version'),undefined)
    assert.ok(find('tab-main') && find('tab-sqlite') && find('tab-company'))
  }
})

test('the checklist is immediately beside Command Center and focuses the existing local TODO',()=>{
  const {view,find,calls,cx,space,panes}=fixture()
  view.rowWidth=760
  const ids=flatten(view.render(cx)).flatMap(n=>n.attrs?.id ?? [])
  assert.equal(ids[ids.indexOf('tab-company')+1],'tab-todo')
  const open=()=>find('tab-todo').attrs.on_click[0]({},cx)
  open()
  open()
  assert.deepEqual(calls,[['tab.new',{name:'Main TODO',mod:'local-todo'}]])
  space.tabs.push({id:'todo123',panes:1,name:'Main TODO',index:3})
  panes.push({tab:'todo123',mod:'local-todo'})
  open()
  assert.deepEqual(calls[1],['tab.select',{id:'todo123'}])
})
