import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {widgets} from '../webkit/mods/clay-library/widgets.js'
import {search} from '../shared/mods/clay-library/library.js'

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')
const native=read('projects/herdr-tabs/native/web.rs')
const pages=[...read('projects/herdr-tabs/native/WebPane.m').matchAll(/@"([a-z]+)#([a-z-]+)"/g)]
const code=read('webkit/mods/clay-library/open-app.js').replace(/^import .+$/gm,'').replace('export function','function')

test('every searchable flavor starts a native tab with a fixed local route',()=>{
  let space={active:true}
  const calls=[], warnings=[]
  const launch=Function('widgets','spaces','run','notify',code+'\nreturn openApp')(widgets,()=>[space],
    (...args)=>calls.push(args),message=>warnings.push(message))
  assert.equal(widgets.length,7)
  assert.equal(pages.length,15)
  const modes=new Set()
  for (const app of widgets) for(const {id:mode,name} of app.flavors){
    assert.ok(search(widgets,name,'widget').includes(app))
    launch(app.id,mode)
    assert.deepEqual(calls.at(-1),['tab.new',{name:app.name,mod:'local-studio',props:{mode}}])
    const kind=Number(native.match(new RegExp('"'+mode+'" => Some\\((\\d+)\\)'))?.[1])
    const [,page,fragment]=pages[kind-7]
    assert.equal(fragment,mode)
    assert.ok(existsSync(new URL('../webkit/mods/clay-library/'+page+'-tools.html',import.meta.url)))
    modes.add(mode)
  }
  assert.equal(modes.size,15)
  launch('edit-image','tone')
  launch('__proto__','poster')
  launch('write-post','https://invalid.example')
  space.machine='remote'
  launch('edit-image','crop')
  assert.equal(warnings.length,1)
  assert.equal(calls.length,15)
})

test('Studio fallback only opens an explicit local flavor on a checkout-owned server',async()=>{
  const src=read('webkit/mods/local-studio/main.js').replace(/^import .+$/gm,'').replace('export default class','return class')
  const opened=[],starts=[]
  let mode, machine, status='running', task
  const cx={notify(){},spawn(fn){task=fn(cx)},open_url(url){opened.push(url)}}
  const host={View:class{},props:()=>({mode}),spaces:()=>[{active:true,machine}],
    checking:()=>false,appHome:()=>'/profile',exec:async(...args)=>{starts.push(args);return {code:0,stdout:status}}}
  const View=Function(...Object.keys(host),src)(...Object.values(host))
  const view=new View()
  assert.equal(starts.length,0)
  for(const [,page,fragment] of pages){
    mode=fragment
    view.open(cx)
    view.open(cx)
    await task
    assert.equal(opened.at(-1),'http://127.0.0.1:5186/studio/'+page+'#'+fragment)
  }
  assert.equal(starts.length,15)
  assert.deepEqual(starts[0][1],['-IB','/profile/clay-data/company.py','start'])
  mode='https://invalid.example'
  view.open(cx)
  mode='shot'
  machine='remote'
  view.open(cx)
  assert.equal(starts.length,15)
  machine=null
  status='occupied'
  view.open(cx)
  await task
  assert.ok(view.error)
  assert.equal(opened.length,15)
})
