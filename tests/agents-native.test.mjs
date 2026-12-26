import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import * as model from '../shared/mods/clay-agents/model.js'

// Bind the real mod callbacks in two independent views sharing only Herdr state.
function element() {
  const nodes = [], bindings = {}
  let attached = false
  function attach(value) {
    value?.attachOnce?.()
    nodes.push(value)
  }
  const view = new Proxy({ nodes, bindings }, { get(obj, key) {
    if (key in obj) return obj[key]
    if (attached) throw Error('Element already added to a parent')
    if (key === 'attachOnce') return () => { attached = true }
    if (key === 'child') return value => { attach(value); return view }
    if (key === 'children') return list => { list.forEach(attach); return view }
    if (key === 'when') return (ok, add) => ok ? add(view) : view
    return (...args) => { bindings[key] = args; return view }
  } })
  return view
}
const items = node => [node, ...(node.nodes ?? []).flatMap(items)]
const root = {address: 't1', created_ms: 123, state: 'live', title: 'PRIVATE OWNER TITLE'}
const child = {owner: 't1', id: 'a', name: 'scene', kind: 'agent', status: 'working', created_ms: Date.now() - 120000}
const records = [child, {...child, id: 'b', name: 'layout', parent: 'a'}, {...child, id: 'job', kind: 'task', name: 'Command 7'}]
const mod = readFileSync(new URL('../shared/mods/clay-agents/main.js', import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '').replace('export default class', 'return class')

function harness() {
  const state = new Map(), commands = [], orders = []
  const data = {part: 'tree', space: 's', focus: {terminal: 't1', pane: 'p'}, width: 536, owner: {...root}, terms: [], listed: [], hidden: false}
  const host = {
    ...model, View: class {}, div: element, v_flex: element, h_flex: element, image: element, svg: element,
    agents: () => [{address: 't1', app: 'codex', tab: 'tab', pane: 'p', program: {name: 'Codex', agent: true}},
      {address: 't2', app: 'codex', tab: 'tab'}, ...data.listed],
    terminals: () => [data.owner, ...data.terms], panes: () => [], focused: () => data.focus,
    spaces: () => [{id: 's', active: data.space === 's', tabs: [{id: 'tab'}]}, {id: 'other', active: data.space !== 's', tabs: []}],
    checking: () => false, props: () => ({part: data.part}), layoutOptions: () => ({}),
    layout: () => ({children: [{id:'clay-workspace', children:[{id: 'sidebar', size: {px: data.width}},
      {id:'work', children:[{id: 'clay-activity', hidden: data.hidden}]}]}]}),
    theme: () => ({selected: '#facade'}), setAgentOrder: a => orders.push(a),
    shared: key => state.get(key), setShared: (key, value) => state.set(key, value), run: (...args) => commands.push(args)
  }
  const View = Function(...Object.keys(host), mod)(...Object.values(host))
  const views = {tree: new View(), focus: new View()}
  for (const instance of Object.values(views)) instance.activity = records
  function render(part) {
    data.part = part
    return items(views[part].render())
  }
  const find = (part, id) => render(part).find(n => n.bindings?.id?.[0] === id)?.bindings
  const click = (part, id) => find(part, id).on_click[0]({}, {stop_propagation(){}, notify(){}})
  const card = () => render('focus').filter(n => typeof n === 'string').join('|')
  return {host, data, commands, orders, state, views, find, click, card}
}

test('only the public assignment and stage appear on child rows, including accessible rail labels', () => {
  const {views,find,state,data}=harness()
  views.tree.activity=[{...child,assignment:'Clay workspace navigation',stage:'Verifying',private:'SECRET'}]
  const row=()=>find('tree','entry-codex:t1:a')
  assert.match(row().tooltip[0],/scene · Clay workspace navigation · Verifying/)
  assert.doesNotMatch(row().accessibility_label[0],/SECRET|PRIVATE/)
  data.width=44
  assert.match(row().accessibility_label[0],/Clay workspace navigation/)
  assert.doesNotMatch(JSON.stringify([...state]),/Clay workspace navigation/)
})

test('subagent and nested dot select metadata, preserve folds, and return to their immediate parent', () => {
  const {click, card, find, commands, orders, state, views} = harness()
  click('tree', 'entry-codex:t1:a')
  assert.deepEqual(find('tree', 'entry-codex:t1:a').bg, ['#facade'])
  assert.deepEqual(find('tree', 'entry-t1').aria_selected, [false])
  assert.match(card(), /scene\|Subagent · working\|Created 2m ago\|← Parent · Codex · t1\|1 subagent/)
  assert.doesNotMatch(card(), /PRIVATE/)
  assert.doesNotMatch(JSON.stringify([...state]), /PRIVATE|scene/)
  click('tree', 'fold-codex:t1:a')
  assert.equal(find('tree', 'entry-codex:t1:b'), undefined)
  assert.match(card(), /scene/)
  click('tree', 'fold-codex:t1:a')
  click('focus', 'dot-codex:t1:b')
  assert.match(card(), /layout.*Parent · scene/)
  assert.deepEqual(find('tree', 'entry-codex:t1:b').aria_selected, [true])
  click('focus', 'preview-parent')
  views.focus.activity = [{...child, status: 'done'}, ...records.slice(1)]
  assert.match(card(), /scene\|Subagent · done/)
  assert.deepEqual(commands, [])
  click('focus', 'preview-parent')
  assert.deepEqual(commands, [['pane.focus', {terminal: 't1'}]])
  assert.deepEqual(orders.at(-1), ['t1', 't2'])
  assert.equal(find('focus', 'preview-parent'), undefined)
})

test('background processes and narrow sidebar support previews, normal navigation and accessible return', () => {
  const {data, commands, find, click, card} = harness()
  click('focus', 'dot-codex:t1:job')
  assert.match(card(), /Command 7\|Background process · working/)
  data.width = 44
  assert.match(find('focus', 'preview-parent').accessibility_label[0], /Return to parent Codex/)
  assert.deepEqual(commands, [])
  click('tree', 'entry-t2')
  assert.deepEqual(commands, [['terminal.peek', {terminal: 't2'}]])
  assert.equal(find('focus', 'preview-parent'), undefined)
})

test('a stale poll cannot discard a new selection, fresh removal and navigation clear it permanently', () => {
  const {views, click, data, find, commands} = harness()
  const active = () => Boolean(find('focus', 'preview-parent'))
  for (const field of ['focus', 'space', 'owner', 'removed']) {
    click('tree', 'entry-codex:t1:a')
    assert.ok(active())
    views.focus.activity = []
    views.focus.sampledAt = 0
    assert.ok(!active())
    views.focus.activity = records
    assert.ok(active())
    const original = {...data}
    if (field === 'focus') data.focus = {terminal: 't2'}
    if (field === 'space') data.space = 'other'
    if (field === 'owner') data.owner = {...root, created_ms: 124}
    if (field === 'removed') {
      views.focus.activity = []
      views.focus.sampledAt = Date.now() + 1
    }
    assert.ok(!active())
    Object.assign(data, original)
    views.focus.activity = records
    assert.ok(!active())
  }
  assert.deepEqual(commands, [])
})

test('stock native agent navigation uses listed membership and peeks only at real children', () => {
  const {click, data, commands} = harness()
  data.terms.push({address: 't3', parent: 't1', state: 'live'}, {address: 't4', parent: 't1', state: 'live'})
  data.listed.push({address: 't3', app: 'codex', tab: 'tab'})
  click('tree', 'entry-t3')
  click('focus', 'dot-t4')
  assert.deepEqual(commands, [['pane.focus', {terminal: 't3'}], ['terminal.peek', {terminal: 't4'}]])
})

test('bottom activity follows selection, discards stale work and closes without a sidebar', async () => {
  const {host, data, commands, views, click, find} = harness()
  const id = 'a'.repeat(24)
  const job = {...child, kind: 'task', id: 'job-9', name: 'Command 9'}
  views.tree.activity = views.focus.activity = [{...child, id}, job]
  const pending = [], timers = new Map(), requests = []
  const cx = {notify(){}, spawn(fn){pending.push(fn(this))}, timer:{every(ms, fn){timers.set(ms, fn)},after(_ms, fn){fn(cx)}}}
  const drain = async () => { while (pending.length) await pending.shift() }
  let visible, target, total
  const scroll = {offset:()=>({x:0}),viewport_size:()=>({width:640}),content_size:()=>({width:640}),
    scroll_to_item:i=>{target=i},release(){}}
  Object.assign(host, {VirtualListScrollHandle:{new:()=>scroll},
    h_virtual_list:(id,n,width,key,draw)=>{
      total=n
      const range=visible??{start:0,end:n}
      const slice=draw(range)
      assert.equal(slice.length,range.end-range.start)
      return element().id(id).children(slice)
    }})
  let status = 'working'
  Object.assign(host, {props: () => ({part:'activity',nativePreview:true}), settings:()=>({zoom:1}), appHome: () => '/test', window:()=>({}),
    readTextFile:async () => '', exec: async (bin, args) => {
      if (args[2] === '/test/clay-data/scenes.py') return {code: 0, stdout: 'stopped'}
      requests.push([bin, ...args])
      const task = args[2].endsWith('job-9')
      return {code: 0, stdout: JSON.stringify({kind: task ? 'task' : 'agent', created: +args[3], status,
        name: task ? job.name : child.name, runs: 2, tools: 3, tokens:task ? null : {total:12500,output:850}, private: 'MUST STAY PRIVATE',
        timeline: [{at: child.created_ms, count: 3, label: 'Tool run'}, {at: child.created_ms, count: 2, label:'Agent update'},
          ...Array.from({length: 60}, (_, i) => ({at: child.created_ms + 1000 * (60-i), label: 'Event ' + (60-i), count: 1}))],
        updates: [{at: child.created_ms, stage: 'Verifying', file: 'gantt.js', title: 'Gantt views', tests: 7}]})}
    }})
  const load = key => Function(...Object.keys(host), readFileSync(new URL('../shared/mods/clay-board/' + key + '.js', import.meta.url), 'utf8')
    .replace(/^import .*$/gm, '').replace(/export (default )?class /, 'return class '))(...Object.values(host))
  host.Details = load('details')
  const Board = load('main')
  const board = new Board()
  board.init({}, cx)
  const render = () => items(board.render())
  const text = () => render().filter(item => typeof item === 'string').join('|')
  const tick = () => timers.get(400)(cx)
  data.hidden = true
  click('tree', 'entry-codex:t1:' + id)
  data.hidden = false
  assert.deepEqual(commands, [['layout.show', {id:'clay-activity'}]])
  assert.match(text(), /Reading activity/)
  tick()
  await drain()
  assert.match(text(), /scene.*Gantt views.*7 tests passed.*12.5k tokens · 850 output.*5 requests/)
  assert.doesNotMatch(text(), /MUST STAY PRIVATE|Tool run|Agent update/)
  assert.deepEqual(requests[0], ['/usr/bin/python3', '-B', '/test/mods/clay-agents/details.py', 'codex:t1:' + id, String(child.created_ms)])
  assert.equal(target,total-1)
  visible={start:total-4,end:total}
  assert.match(text(), /Event 57.*Event 58.*Event 59.*Event 60/)
  assert.doesNotMatch(text(), /Event 56/)
  visible={start:2,end:6}
  assert.match(text(), /Event 1.*Event 2.*Event 3.*Event 4/)
  assert.doesNotMatch(text(), /Event 60/)
  visible=null
  scroll.offset = () => ({x:292})
  const wheel = render().find(n => n.bindings?.id?.[0] === 'child-activity').bindings.on_scroll_wheel[0]
  const wheelCx = {notify(){},timer:cx.timer,stop_propagation(){}}
  wheel({delta:{x:0,y:8},delta_lines:{y:1}},wheelCx)
  assert.equal(target,1)
  wheel({delta:{x:0,y:-18}},wheelCx)
  assert.equal(target,1)
  wheel({delta:{x:0,y:-18}},wheelCx)
  assert.equal(target,6)
  wheel({delta:{x:90,y:40}},wheelCx)
  assert.equal(target,6)
  status = 'done'
  board.activity.next = 0
  tick()
  await drain()
  assert.match(text(), /scene.*Gantt views/)
  board.activity.next = 0
  tick()
  click('focus', 'preview-parent')
  click('focus', 'dot-codex:t1:job-9')
  await drain()
  assert.doesNotMatch(text(), /scene/)
  tick()
  await drain()
  assert.match(text(), /Command 9.*Background process/)
  assert.doesNotMatch(text(), /Gantt views/)
  render().find(n => n.bindings?.id?.[0] === 'close-activity').bindings.on_click[0]()
  assert.equal(text(), '')
  assert.equal(find('focus', 'preview-parent'), undefined)
  assert.deepEqual(commands, [['layout.show', {id:'clay-activity'}], ['pane.focus', {terminal:'t1'}], ['layout.hide', {id:'clay-activity'}]])
})

test('activity rail fades only beyond visible edges without intercepting horizontal gestures', () => {
  let width=640, x=0, content=1460, paint=0, pending
  const scroll={offset:()=>({x}),viewport_size:()=>({width}),content_size:()=>({width:content})}
  const host={
    div:element,h_flex:element,v_flex:element,h_virtual_list:id=>element().id(id),
    VirtualListScrollHandle:{new:()=>scroll},
    PathBuilder:{fill:element},
    Background:{linear_gradient:(angle,from,to)=>({angle,from,to})},
    window:{paint_path:(_path,gradient)=>element().gradient(gradient)}
  }
  const source=readFileSync(new URL('../shared/mods/clay-board/details.js',import.meta.url),'utf8')
    .replace(/^import .*$/gm,'').replace('export class','return class')
  const Details=Function(...Object.keys(host),source)(...Object.values(host))
  const detail=new Details()
  detail.key='test'
  detail.record={kind:'agent',name:'Test',status:'done'}
  detail.items=Array.from({length:10},()=>({title:'Run',at:10,count:1}))
  const cx={notify(){paint++},stop_propagation(){assert.fail('horizontal gestures belong to the list')},
    timer:{after(ms,fn){assert.equal(pending,undefined); pending=()=>{pending=undefined;fn(cx)}}}}
  const render=()=>items(detail.render({surface:'#aabbccff',accent:'#dfb3ff',working:'#54d4faff'},'test'))
  const view=id=>render().find(node=>node.bindings?.id?.[0]===id)
  const update=()=>view('activity-viewport').bindings.on_size_change[0]({width},cx)
  const swipe=()=>view('child-activity').bindings.on_scroll_wheel[0]({delta:{x:32,y:0}},cx)
  const fades=()=>render().flatMap(node=>node.bindings?.gradient??[])
  const left=[{angle:270,from:'#aabbcc00',to:'#aabbccff'},{angle:270,from:'#dfb3ff00',to:'#dfb3ff55'}]
  const right=[{angle:90,from:'#aabbcc00',to:'#aabbccff'},{angle:90,from:'#54d4fa00',to:'#54d4fa55'}]
  update()
  pending()
  assert.deepEqual(fades(),right)
  assert.deepEqual(view('activity-fade-right').bindings.right,[0])
  swipe()
  swipe()
  x=120
  pending()
  assert.deepEqual(fades(),[...left,...right])
  assert.deepEqual(view('activity-fade-left').bindings.left,[0])
  swipe()
  x=121
  pending()
  assert.equal(paint,2)
  swipe()
  x=content-width-0.5
  pending()
  assert.deepEqual(fades(),left)
  width=content
  update()
  pending()
  assert.deepEqual(fades(),[])
  width=0
  update()
  pending()
  assert.deepEqual(fades(),[])
  assert.ok(view('activity-rail'))
  assert.doesNotMatch(source,/Scrollbar|overflow_x_scrollbar/)
})

test('completed filter keeps parent tabs, active descendants, idle children and background tasks', () => {
  const { state, views, click, find, card } = harness()
  const completed = {...child, status:'done'}
  const idle = {...child, id:'idle', status:'idle'}
  for (const v of Object.values(views)) v.activity = [completed, ...records.slice(1), idle]
  click('tree', 'entry-codex:t1:a')
  assert.match(card(),/Subagent · done/)
  state.set('clay.showCompleted', false)
  assert.equal(find('tree','entry-codex:t1:a'),undefined)
  assert.ok(find('tree','entry-t1'))
  for (const id of ['b','idle','job']) assert.ok(find('tree','entry-codex:t1:'+id))
  assert.equal(find('focus','dot-codex:t1:a'),undefined)
  assert.ok(find('focus','dot-codex:t1:b'))
  click('tree','entry-codex:t1:b')
  assert.match(card(),/Parent · Codex/)
  state.set('clay.showCompleted', true)
  assert.ok(find('tree','entry-codex:t1:a'))
  assert.ok(find('focus','dot-codex:t1:a'))
})

test('footer refreshes Mac free space independently of credits and keeps status navigation at narrow widths', async () => {
  const source = readFileSync(new URL('../shared/mods/clay-status/main.js', import.meta.url), 'utf8')
    .replace(/^import .*$/gm, '').replace('export default class', 'return class')
  let pending, tick, result = {free:80e9,total:250e9}, visible=true, checking=false
  const readers = [], commands=[]
  const host = {
    View: class {}, div: element, h_flex: element, settings:()=>({zoom:1.5}),
    checking: () => checking, appHome: () => '/test', window: () => ({visible}),
    spaces:()=>[{id:'work',name:'Work',active:true}],shared:()=>null,
    agents:()=>[{space:'work',status:'working',address:'test'},{space:'other',status:'working'}],
    run:(...args)=>commands.push(args),
    theme: () => ({done: 'green', blocked: 'amber'}),
    exec: async (file, args) => {
      readers.push([file,...args])
      return {code: result ? 0 : 1, stdout: JSON.stringify(result)}
    }
  }
  const Status = Function(...Object.keys(host), source)(...Object.values(host))
  const panel = new Status()
  const cx = {spawn(fn) { pending = fn(cx) }, notify() {},
    timer: {every(ms, fn) { assert.equal(ms, 60000); tick = fn }}}
  const render=()=>items(panel.render())
  const get=id=>render().find(n=>n.bindings?.id?.[0]===id)
  const resize=width=>get('clay-status').bindings.on_size_change[0]({width:width*1.5},cx)
  checking=true
  panel.init({},cx)
  assert.equal(readers.length,0)
  checking=false
  panel.init({},cx)
  await pending
  const wide=render()
  assert.deepEqual(wide.filter(v=>typeof v==='string'),
    ['Clay','Work','Mac 80.0 GB free','1 working','0 blocked','0 done','Library'])
  assert.ok(wide.some(n => n.bindings?.w?.[0] === '32%' && n.bindings.bg[0] === 'green'))
  assert.match(get('mac-free-space').bindings.tooltip[0],/80.0 GB free of 250.0 GB/)

  resize(420)
  result = {free:25e9,total:250e9}
  get('mac-free-space').bindings.on_click[0]({}, cx)
  tick(cx)
  await pending
  const narrow=render()
  assert.ok(narrow.includes('25.0 GB free') && narrow.includes('1 working'))
  assert.deepEqual(get('mac-free-space').bindings.text_color,['amber'])
  assert.ok(!narrow.some(n=>n.bindings?.w?.[0]==='10%'))

  resize(320)
  assert.ok(render().includes('25.0 GB free'))
  assert.deepEqual(get('working').bindings.tooltip,['1 working'])
  for(const id of ['commands','working','toggle-library'])get(id).bindings.on_click[0]({},cx)
  assert.deepEqual(commands,[['app.palette'],['agent.focus',{terminal:'test'}],['layout.toggle',{id:'clay-library'}]])

  visible=false
  tick(cx)
  assert.equal(readers.length,2)
  visible=true
  for(const bad of [null,{total:0,free:1},{free:-1,total:2},{free:5,total:2}]){
    result=bad
    tick(cx)
    await pending
    assert.ok(render().includes('Mac —'))
    assert.match(get('mac-free-space').bindings.tooltip[0],/Disk unavailable/)
  }
  assert.deepEqual(readers,Array(6).fill(['/usr/bin/python3','-I','-B','/test/mods/clay-usage/disk.py']))
})

test('sidebar usage card reads only the local Codex usage helper',async()=>{
  const source = readFileSync(new URL('../shared/mods/clay-usage/main.js', import.meta.url), 'utf8')
    .replace(/^import .*$/gm, '').replace('export default class', 'return class')
  let pending
  const paths=[]
  const host={View:class {},div:element,h_flex:element,v_flex:element,appHome:()=>'/test',
    checking:()=>false,theme:()=>({}),layout:()=>({}),
    exec:async(_,args)=>{paths.push(...args);return {code:0,stdout:'{"credits":"3.50"}'}}}
  const Usage=Function(...Object.keys(host),source)(...Object.values(host))
  const card=new Usage()
  const cx={spawn(fn){pending=fn(cx)},notify(){},timer:{every(){}}}
  card.init({},cx)
  await pending
  const text=items(card.render())
  assert.deepEqual(paths,['/test/mods/clay-usage/usage.py'])
  assert.ok(text.includes('Credits') && text.includes('3.50'))
  assert.ok(!text.some(n=>n.bindings?.id?.[0]==='mac-free-space'))
})
