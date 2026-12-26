import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {avatarFor} from '../webkit/mods/clay-library/avatars.js'
import * as model from '../shared/mods/clay-library/library.js'
import {purposes,chooseFlavor} from '../webkit/mods/clay-library/purposes.js'

const read = file => readFileSync(new URL('../webkit/mods/clay-library/'+file,import.meta.url),'utf8')
const catalog = model.parseCatalog(read('catalog.json'))
const groups = purposes(catalog)
const implement = groups.find(group => group.flavors.some(f=>f.id==='devin-style'))
const walk = n => [n,...(n.nodes ?? []).flatMap(walk)]
function element() {
  const el = new Proxy({props:{},nodes:[]},{get(node,key){
    if (key in node) return node[key]
    if (key==='child') return child => {node.nodes.push(child);return el}
    if (key==='when') return (ok,fn) => ok ? fn(el) : el
    return (...args) => {node.props[key]=args;return el}
  }})
  return el
}

const widgets = Function(read('widgets.js').replace(/^import .*$/gm,'')
  .replace(/^export /gm,'')+'\nreturn widgets')()

test('WebKit uses a distinct PNG portrait for every agent and app purpose',()=>{
  const paths=[...groups,...widgets].map(avatarFor)
  assert.equal(new Set(paths).size,18)
  for (const path of paths) assert.match(path,/^mods\/clay-library\/avatar-[a-z0-9-]+\.png$/)
})

function open(prefs = new Map(), agents=true, runtime={}) {
  const drags=[], apps=[]
  let watches=0, connections=0
  const input = ()=>{
    let value=''
    const events={}
    return {value:()=>value,on:(k,fn)=>events[k]=fn,focus(){},
      set_value:v=>{value=v;events.change({},cx)}}
  }
  const host = {
    ...model, avatarFor, purposes, chooseFlavor, View:class {}, div:element, h_flex:element, v_flex:element,
    InputState:{new:input}, Input:{new:element}, image:path=>element().path(path),
    Connections:class {init(){connections++} render(){return element().id('mcp-connections')}},
    watchFocus:()=>watches++,commandCenterFocused:()=>agents,widgets,
    openApp:(...args)=>apps.push(args),
    localStorage:{getItem:key=>prefs.get(key),setItem:(key,v)=>prefs.set(key,v)},
    herdr:{appHome:()=>'/demo',theme:()=>({}),checking:()=>true,beginLibraryDrag:id=>drags.push(id),...runtime}
  }
  const View=Function(...Object.keys(host),read('main.js').replace(/^import .*$/gm,'')
    .replace('export default class','return class'))(...Object.values(host))
  const view=new View(), cx={notify(){},stop_propagation(){},spawn(fn){fn(this)}}
  view.init({},cx)
  if(!runtime.readTextFile)view.catalog=catalog
  assert.equal(watches,1)
  const render=()=>walk(view.render(cx))
  const focus=value=>{agents=value;return render()}
  const get=id=>render().find(n=>n.props?.id?.[0]==='library-'+id)
  const click=id=>get(id).props.on_click[0]({},cx)
  const hover=(id,on=true)=>get('card-'+id).props.on_hover[0](on,cx)
  const query=s=>view.state.input.set_value(s)
  const wheel=(id,x,y,options={})=>{
    let stopped=0
    get(id).props.on_scroll_wheel[0]({delta:{x,y},delta_lines:{x,y},...options},
      {...cx,stop_propagation(){stopped++}})
    return stopped
  }
  return {view,prefs,drags,render,get,click,hover,query,wheel,focus,apps,connections:()=>connections}
}

for (const mode of ['list','grid']) test(mode+' shows purposes and their selected flavors without a brief panel',()=>{
  const {view,render,get,click,hover,drags,prefs,query}=open()
  click('view-'+mode)
  const rows=get('results-'+mode)
  assert.ok(rows.props.overflow_y_scrollbar)
  if (mode==='grid') {
    assert.equal(rows.nodes.length,Math.ceil(groups.length/3))
    assert.ok(rows.nodes.every(line=>line.nodes.length===3))
    assert.ok(view.render().props.px[0]<=6)
  }
  const nodes=render()
  assert.ok(nodes.some(n=>n.props?.id?.[0]==='mcp-connections'))
  assert.equal(nodes.filter(n=>n.props?.path).length,groups.length)
  for (const group of groups) assert.ok(nodes.includes(group.name))
  assert.ok(!nodes.includes('Brief template') && !get('copy') && !get('pin'))
  assert.ok(catalog.every(item=>!nodes.includes(item.brief)))
  const {id,flavors}=implement
  const label=()=>get('flavor-'+id).nodes[0]
  assert.equal(label(),flavors[0].name)
  assert.equal(get('next-'+id),undefined)
  hover(id)
  let stopped=false
  get('next-'+id).props.on_mouse_down[1]({}, {stop_propagation:()=>{stopped=true}})
  assert.ok(stopped)
  click('prev-'+id)
  assert.equal(label(),flavors.at(-1).name)
  click('next-'+id)
  assert.equal(label(),flavors[0].name)
  click('next-'+id)
  assert.equal(label(),flavors[1].name)
  assert.deepEqual(drags,[])
  assert.deepEqual(walk(get('item-'+id)).find(n=>n.props?.path).props.path,[avatarFor(implement)])
  get('item-'+id).props.on_mouse_down[1]()
  assert.deepEqual(drags,[flavors[1].id])
  hover(id,false)
  assert.equal(get('prev-'+id),undefined)
  const other=groups.find(g=>g.id!==id && g.flavors.length>1)
  hover(other.id)
  click('next-'+other.id)
  assert.equal(label(),flavors[1].name)
  const restored=open(prefs)
  assert.equal(restored.get('flavor-'+id).nodes[0],flavors[1].name)
  assert.equal(restored.get('flavor-'+other.id).nodes[0],other.flavors[1].name)
  click('view-'+(mode==='list'?'grid':'list'))
  assert.equal(label(),flavors[1].name)
  query('devin-style')
  assert.equal(label(),flavors[1].name)
  click('filter-role')
  assert.equal(get('item-'+id),undefined)
  click('filter-workflow')
  assert.equal(label(),flavors[1].name)
})

test('grid captions use pixel line heights that fit the card even with both text rows visible',()=>{
  for (const agents of [false,true]) {
    const {view,get,click,wheel,apps}=open(new Map(),agents)
    click('view-grid')
    const grid=get('results-grid')
    assert.ok(grid.nodes.every(row=>row.nodes.length===3))
    assert.ok(grid.props.overflow_y_scrollbar)
    if (!agents) assert.ok(view.render().props.px[0]<=4)
    const names=new Set()
    for (const entry of agents ? groups : widgets) {
      const item=get('item-'+entry.id)
      const [image,title,flavor]=item.nodes
      const height=get('card-'+entry.id).props.h[0]
      let needed=image.props.size[0]+2*item.props.gap[0]+2*item.props.border[0]
      for (const caption of [title,flavor]) {
        const line=caption.props.line_height[0]
        assert.match(line,/^\d+px$/)
        const allowed=(caption.props.h ?? caption.props.max_h)[0]
        assert.ok(parseInt(line)>=caption.props.text_size[0])
        assert.equal(allowed,parseInt(line)*(agents ? 2 : 1))
        needed+=allowed
      }
      assert.ok(needed<=height)
      assert.equal(flavor.nodes[0],entry.flavors[0].name)
      assert.ok(item.props.accessibility_label[0].startsWith(entry.name+' · '))
      if (agents) continue
      assert.ok(height<=80)
      assert.equal(title.nodes[0],entry.gridTitle)
      assert.ok(entry.gridTitle.length>0 && entry.gridTitle.length<=10)
      names.add(entry.gridTitle)
      assert.equal(wheel('flavor-'+entry.id,0,-1),1)
      click('item-'+entry.id)
      assert.deepEqual(apps.at(-1),[entry.id,entry.flavors[1].id])
    }
    if (!agents) {
      assert.equal(names.size,widgets.length)
      click('view-list')
      for (const {id,name} of widgets) assert.ok(walk(get('item-'+id)).includes(name))
    }
  }
})

test('wheel changes flavors on the label or arrows and preserves vertical list and grid scrolling',()=>{
  for (const mode of ['list','grid']) {
    const {wheel,get,click,hover}=open()
    click('view-'+mode)
    const {id,flavors}=implement
    const card='card-'+id
    const label=()=>get('flavor-'+id).nodes[0]
    hover(id)
    assert.equal(wheel(card,1,-10),0)
    assert.equal(label(),flavors[0].name)
    assert.equal(wheel('flavor-'+id,0,-1),1)
    assert.equal(label(),flavors[1].name)
    assert.equal(wheel('prev-'+id,0,1),1)
    assert.equal(label(),flavors[0].name)
    assert.equal(wheel(card,0,-1,{modifiers:{shift:true}}),1)
    assert.equal(label(),flavors[1].name)
    assert.equal(wheel(card,1,0),1)
    assert.equal(label(),flavors[0].name)
    const touch = {delta_lines:undefined,touch_phase:'moved'}
    wheel(card,-8,0,touch)
    assert.equal(label(),flavors[0].name)
    wheel(card,-22,0,touch)
    wheel(card,-60,0,touch)
    assert.equal(label(),flavors[1].name)
  }
})


test('non-Command Center tabs show apps without agent actions or MCP connections',()=>{
  const {render,get,click,focus,apps,drags,connections,wheel,hover}=open(new Map(),false)
  assert.ok(render().includes('App library'))
  assert.equal(connections(),0)
  assert.equal(get('reload'),undefined)
  assert.equal(get('filter-all'),undefined)
  assert.ok(!render().some(n=>n.props?.id?.[0]==='mcp-connections'))
  assert.ok(!render().includes('Agent library'))
  for (const {id,flavors} of widgets) {
    const item=get('item-'+id)
    assert.ok(item)
    assert.deepEqual(walk(item).find(n=>n.props?.path).props.path,[avatarFor(widgets.find(w=>w.id===id))])
    assert.equal(item.props.on_mouse_down,undefined)
    assert.doesNotMatch(item.props.tooltip[0],/Drag/)
    assert.equal(wheel('flavor-'+id,0,-1),1)
    assert.equal(get('flavor-'+id).nodes[0],flavors[1].name)
    click('item-'+id)
    assert.deepEqual(apps.at(-1),[id,flavors[1].id])
  }
  assert.equal(apps.length,7)
  hover('write-post')
  click('next-write-post')
  click('item-write-post')
  assert.deepEqual(apps.at(-1),['write-post','thread'])
  assert.deepEqual(drags,[])
  assert.ok(get('item-write-post'))
  assert.ok(focus(true).includes('Agent library'))
  assert.equal(connections(),1)
  const drag=get('item-'+implement.id).props.on_mouse_down[1]
  assert.ok(focus(false).includes('App library'))
  drag()
  assert.deepEqual(drags,[])
  assert.equal(get('flavor-write-post').nodes[0],'Thread')
  focus(true)
  assert.equal(connections(),1)
})

test('Open gallery restores all apps from a filtered list or grid without changing the agent search',()=>{
  const {query,focus,click,get,prefs,wheel,apps}=open()
  query('devin-style')
  assert.equal(get('view-grid').props.tooltip[0],'Grid view')
  focus(false)
  const button=get('view-grid')
  assert.match(button.props.tooltip[0],/^Open gallery.*Grid view/)
  assert.deepEqual(button.props.accessibility_label,button.props.tooltip)
  wheel('flavor-create-video',0,-1)
  for (const filter of ['pattern','missing app xyz']) {
    query(filter)
    assert.equal(get('item-create-video'),undefined)
    click('view-grid')
    assert.equal(get('clear'),undefined)
    assert.equal(get('view-grid').props.aria_selected[0],true)
    assert.equal(prefs.get('clay.apps.view'),'grid')
    for (const {id} of widgets) assert.ok(get('item-'+id))
    assert.equal(get('flavor-create-video').nodes[0],'Storyboard')
    assert.deepEqual(apps,[])
  }
  focus(true)
  click('view-grid')
  assert.ok(get('item-'+implement.id))
  assert.equal(get('item-pr-reviewer'),undefined)
})

test('search, filters, preferred view and selected flavors remain independent across contexts',()=>{
  const {query,focus,click,get,prefs}=open()
  click('filter-workflow')
  query('Devin-style')
  assert.ok(get('item-'+implement.id))
  focus(false)
  assert.ok(get('item-write-post'))
  click('view-grid')
  query('pattern')
  assert.equal(get('item-write-post'),undefined)
  assert.ok(get('item-create-image'))
  focus(true)
  assert.ok(get('results-list'))
  assert.equal(get('filter-workflow').props.aria_selected[0],true)
  assert.equal(get('item-pr-reviewer'),undefined)
  assert.equal(get('item-grill-with-docs'),undefined)
  assert.ok(get('item-'+implement.id))
  focus(false)
  assert.ok(get('results-grid'))
  assert.ok(get('item-create-image'))
  assert.equal(get('item-write-post'),undefined)
  click('clear')
  assert.ok(get('item-write-post'))
  assert.ok(open(prefs,false).get('results-grid'))
  assert.ok(open(prefs,true).get('results-list'))
})

test('app-first startup loads the agent catalog independently and recovers from an empty search',async()=>{
  let reads=0
  const {focus,get,query,click,drags,render}=open(new Map(),false,{
    checking:()=>false,readTextFile:async()=>{reads++;return read('catalog.json')}
  })
  await Promise.resolve()
  assert.equal(reads,1)
  focus(true)
  assert.ok(get('item-'+implement.id))
  query('no-such-purpose-xyz')
  click('filter-role')
  assert.ok(render().includes('Show all agents'))
  click('show-all')
  for(const group of groups) assert.ok(get('item-'+group.id))
  get('item-'+implement.id).props.on_mouse_down[1]()
  assert.deepEqual(drags,[implement.flavors[0].id])
  query('no-such-purpose-xyz')
  click('filter-all')
  assert.ok(get('item-'+implement.id))
})

test('missing catalog is distinct from filtered results and retry restores cards',async()=>{
  let data=null
  const {get,click,render}=open(new Map(),true,{checking:()=>false,readTextFile:async()=>data})
  await Promise.resolve()
  assert.ok(render().includes('Agent catalog unavailable.'))
  data=read('catalog.json')
  click('show-all')
  await Promise.resolve()
  assert.ok(get('item-'+implement.id))
})
