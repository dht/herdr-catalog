import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import * as spaces from '../shared/mods/clay-spaces/spaces.js'
import * as board from '../shared/mods/clay-board/board.js'

// Exercise real click handlers and CLI against an isolated inbox. Only the
// Herdr view primitives and the OS host are simulated.
function element() {
  const nodes=[], bindings={}
  const view=new Proxy({nodes,bindings}, {get(obj,k) {
    if(k in obj) return obj[k]
    if(k==='child') return value=>{ nodes.push(value); return view }
    if(k==='children') return list=>{nodes.push(...list); return view}
    if(k==='when') return (ok,add)=>ok ? add(view) : view
    return (...args)=>{bindings[k]=args;return view}
  }})
  return view
}
const items = node => [node,...(node.nodes??[]).flatMap(items)]
const find = (view,id) => items(view.render()).find(n=>n.bindings?.id?.[0]===id)

test('the native Inbox counts only pending requests, confirms choices once and displays text replies inline', async t=>{
  const home=mkdtempSync(join(tmpdir(),'clay-native-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  symlinkSync(fileURLToPath(new URL('../herdr/data',import.meta.url)),join(home,'clay-data'),'dir')
  const env={...process.env,CLAY_INBOX_DIR:join(home,'records')}
  const cli = (args,input)=>JSON.parse(execFileSync(process.execPath,[join(home,'clay-data/inbox/cli.mjs'),...args],
    {env,input:JSON.stringify(input),encoding:'utf8'}))
  const ask = (kind,extra={})=>cli(['ask'],{kind,title:'Draft',asker:'reviewer',context:'Example',...extra}).id
  const request=ask('choice',{options:['A','--answer=$(example)']})
  const approval=ask('approval'), text=ask('text')
  const pending=[], calls=[], commands=[]
  const cx={focus_handle(){return {}},notify(){},spawn(fn){pending.push(fn(this))},timer:{every(){}},open_url:url=>calls.push(url)}
  const drain=async()=>{while(pending.length) await pending.shift()}
  const click=(view,id)=>find(view,id).bindings.on_click[0]({},cx)
  let part='sidebar', width=536
  const palette={accent:'#ddb3ff',surface:'#33173b',raised:'#40254a'}
  const host={...board,...spaces,View:class {},div:element,h_flex:element,v_flex:element,svg:element,
    TextareaState:{new:()=>({on(){},value:()=>""})},Textarea:{new:element},
    h_resizable:key=>element().id(key),resizable_panel:element,
    checking:()=>false,appHome:()=>home,home:()=>home,spaces:()=>[],agents:()=>[],terminals:()=>[],window:()=>({}),
    layout:()=>({children:[{id:'sidebar',size:{px:width}}]}),props:()=>({part}),theme:()=>palette,shared:()=>'',setShared(){},run:(...args)=>calls.push(args),
    exec:async (bin,args)=>{
      assert.equal(bin,'/usr/bin/python3')
      assert.equal(args[2],join(home,'clay-data/inbox/native.py'))
      commands.push(args.slice(3))
      const {status:code,stdout}=spawnSync('python3',args,{env,encoding:'utf8'})
      return {code,stdout}
    }}
  // Bind the same named imports as the mod loader without needing GPUI.
  function mod(path) {
    const js=readFileSync(new URL('../shared/mods/'+path+'.js',import.meta.url),'utf8')
      .replace(/^import .*$/gm,'').replace(/export (default )?class /,'return class ')
    return Function(...Object.keys(host),js)(...Object.values(host))
  }
  host.Inbox=mod('clay-board/inbox')
  const Spaces=mod('clay-spaces/main'), Board=mod('clay-board/main')
  const left=new Spaces(), right=new Board()
  left.refreshCount(cx)
  await drain()
  assert.equal(left.count,'3')
  const layout=JSON.parse(readFileSync(new URL('../layouts/clay/layout.json',import.meta.url)))
  const sidebar=layout.children.find(c=>c.id==='sidebar')
  assert.equal(sidebar.size.px,width)
  assert.ok(sidebar.min<=44 && sidebar.max>width)
  assert.equal(layout.resizable,true)
  assert.ok(layout.divider.width>0)
  const slot=sidebar.children.find(c=>c.id==='clay-space-buttons')
  assert.ok(slot.size.px>=find(left,'open-inbox').bindings.h[0]+8+36)
  assert.equal(find(left,'space-Meta').bindings.bg[0],palette.accent)
  assert.equal(find(left,'open-inbox').bindings.bg[0],palette.surface)
  for(width of [44,76,79,80,120,180,268,285,286,360,480,536,720]) {
    const content=items(find(left,'open-inbox'))
    assert.equal(content.includes('📥'),width>=65)
    assert.equal(content.includes('Inbox'),width>=224)
    assert.equal(content.includes('Decisions & overviews'),width>=356)
    const gantt=find(left,'open-gantt')
    assert.equal(gantt.bindings.accessibility_label[0],'Gantt')
    assert.equal(items(gantt).includes('Gantt'),width>=286)
    const inbox=find(left,'open-inbox')
    assert.equal(gantt.bindings.h[0],inbox.bindings.h[0])
    assert.equal(gantt.bindings.h[0],width<80?28:60)
    assert.equal(gantt.bindings.w[0],width<286?32:86)
    assert.ok(gantt.bindings.items_center && gantt.bindings.justify_center)
    if(width<80)assert.equal(gantt.bindings.h[0]+4+inbox.bindings.h[0],60)
    for(const count of ['0','3','12','123']) {
      left.count=count
      const badge=find(left,'inbox-count')
      assert.ok(badge.bindings.items_center && badge.bindings.justify_center)
      assert.ok(items(badge).includes((width<249 || (width>=286 && width<303)) && count==='123' ? '99+' : count))
    }
  }
  click(left,'open-gantt')
  assert.deepEqual(calls.pop(),['tab.new',{name:'Gantt',mod:'clay-board',props:{part:'Gantt'}}])
  click(left,'open-inbox')
  assert.deepEqual(calls.pop(),['tab.new',{name:'Inbox',mod:'clay-board',props:{part:'Inbox'}}])
  assert.equal(find(right,'choose-Attention'),undefined)
  assert.equal(find(right,'new-Attention'),undefined)
  const demo=find(right,'try-openui')
  assert.deepEqual(items(demo).filter(item=>typeof item==='string'),['🎨','Try OpenUI','Explore sample decisions','↗'])
  assert.equal(items(demo).filter(item=>item.bindings?.on_click).length,1)
  assert.equal(demo.bindings.bg[0],palette.surface)
  assert.equal(demo.bindings.h[0],find(left,'open-inbox').bindings.h[0])
  assert.equal(demo.bindings.accessibility_label[0],'Try OpenUI in your browser')
  assert.ok(demo.bindings.w_full && demo.bindings.flex_none)
  assert.match(demo.bindings.tooltip[0],/example decisions and interactive charts/)
  click(right,'try-openui')
  assert.equal(calls.pop(),'http://localhost:5173/?view=openui')
  part='Inbox'
  const tab=new Board()
  tab.init({},cx)
  await drain()
  const resize=items(tab.render()).find(node=>node.bindings?.on_size_change).bindings.on_size_change[0]
  resize({width:550},cx)
  assert.equal(find(tab,'incoming').bindings.w[0],'32%')
  resize({width:1080},cx)
  const split=find(tab,'clay-inbox-quarter')
  assert.equal(split.nodes[0].bindings.size[0],270)
  assert.deepEqual(split.nodes[0].bindings.size_range,[180,920])
  assert.deepEqual(split.nodes[1].bindings.size_range,[350])
  click(tab,'incoming-'+request)
  click(tab,'answer-'+request+'-1')
  const stale=find(tab,'confirm-'+request).bindings.on_click[0]
  click(tab,'incoming-'+approval)
  stale({},cx)
  assert.equal(commands.some(c=>c[0]==='native-resolve'),false)
  click(tab,'answer-'+approval+'-1')
  click(tab,'confirm-'+approval)
  await drain()
  assert.equal(cli(['get',approval]).answer,'reject')
  click(tab,'incoming-'+request)
  click(tab,'answer-'+request+'-1')
  click(tab,'confirm-'+request)
  await drain()
  assert.equal(cli(['get',request]).answer,'--answer=$(example)')
  assert.deepEqual(commands.filter(c=>c[0]==='native-resolve').map(([,id,,index])=>[id,index]),
    [[approval,'1'],[request,'1']])
  assert.equal(find(tab,'preview-'+text),undefined)
  assert.ok(find(tab,'editor-'+text))
  assert.equal(find(tab,'confirm-'+text),undefined)
  left.refreshCount(cx)
  await drain()
  assert.equal(left.count,'1')
})
