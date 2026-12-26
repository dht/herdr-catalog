import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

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

test('archived native Inbox confirms choices once and displays text replies inline', async t=>{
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
  const palette={accent:'#ddb3ff',surface:'#33173b',raised:'#40254a'}
  const host={View:class {},div:element,h_flex:element,v_flex:element,svg:element,
    TextareaState:{new:()=>({on(){},value:()=>""})},Textarea:{new:element},
    h_resizable:key=>element().id(key),resizable_panel:element,
    checking:()=>false,appHome:()=>home,home:()=>home,spaces:()=>[],agents:()=>[],terminals:()=>[],window:()=>({}),
    exec:async (bin,args)=>{
      assert.equal(bin,'/usr/bin/python3')
      assert.equal(args[2],join(home,'clay-data/inbox/native.py'))
      commands.push(args.slice(3))
      const {status:code,stdout}=spawnSync('python3',args,{env,encoding:'utf8'})
      return {code,stdout}
    }}
  // Bind the same named imports as the mod loader without needing GPUI.
  function mod(path) {
    const js=readFileSync(new URL('../archive/clay-inbox/native/'+path+'.js',import.meta.url),'utf8')
      .replace(/^import .*$/gm,'').replace(/export (default )?class /,'return class ')
    return Function(...Object.keys(host),js)(...Object.values(host))
  }
  const Inbox=mod('inbox')
  const inbox=new Inbox()
  const tab={render:()=>inbox.render(palette)}
  inbox.init(cx)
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
  assert.equal(inbox.rows.length,1)
})
