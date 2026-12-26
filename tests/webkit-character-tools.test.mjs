import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
const {JSDOM}=createRequire(new URL('../projects/scene/package.json',import.meta.url))('jsdom')
const html=readFileSync(new URL('../webkit/mods/clay-library/character-tools.html',import.meta.url),'utf8')
const key='clay.character-sheet.v1'
function open(t,mode='profile',data=null){
  const {window:w}=new JSDOM(html,{url:'http://localhost/sheet#'+mode,runScripts:'outside-only'})
  t.after(()=>w.close())
  if(data)w.localStorage.setItem(key,data)
  const state={targets:0,draws:[],downloads:[]}
  w.appAssistant={register(api){state.api=api},focus(){state.targets++}}
  const $=selector=>w.document.querySelector(selector)
  function visit(mode){w.location.hash=mode;w.dispatchEvent(new w.Event('hashchange'))}
  w.URL.createObjectURL=()=> 'blob:local'
  w.URL.revokeObjectURL=()=>{}
  w.HTMLImageElement.prototype.decode=async()=>{}
  Object.defineProperties(w.HTMLImageElement.prototype,{naturalWidth:{value:1800},naturalHeight:{value:2200}})
  w.HTMLAnchorElement.prototype.click=function(){state.downloads.push(this.download)}
  w.HTMLCanvasElement.prototype.getContext=()=>({
    drawImage(...args){state.draws.push(args)},fillRect(){},fillText(){},measureText:t=>({width:t.length*22})
  })
  w.HTMLCanvasElement.prototype.toDataURL=()=> 'data:image/jpeg;base64,AA=='
  w.HTMLCanvasElement.prototype.toBlob=function(cb,type){state.export=[this.width,this.height,type];cb(new w.Blob())}
  w.eval($('script').textContent)
  return {w,$,visit,state}
}

test('sheet details persist between layouts, restore after reopening and support approval and undo',t=>{
  const {w,$,visit,state}=open(t)
  const traits=$('#trait-traits')
  traits.value='Curious';traits.oninput()
  $('#field-traits button').click()
  assert.equal(state.targets,1)
  assert.equal(state.api.context().text,'Curious')
  state.api.apply('Curious and inventive')
  assert.equal(traits.value,'Curious and inventive')
  $('#sheet-undo').click()
  visit('turnaround')
  assert.equal(w.document.querySelectorAll('.slot').length,3)
  const restored=open(t,'profile',w.localStorage.getItem(key))
  assert.equal(restored.$('#trait-traits').value,'Curious')
})

test('palette accepts only five valid colors, stale proposals cannot overwrite manual changes',t=>{
  const {$,state}=open(t)
  $('#ask-colors').click()
  const colors=JSON.parse(state.api.context().text)
  assert.throws(()=>state.api.apply('["red"]'),/five/)
  colors[1]='#112233'
  state.api.apply(JSON.stringify(colors))
  assert.equal($('#sheet-colors label:nth-child(2) input').value,'#112233')
  state.api.context()
  $('#trait-name').oninput()
  assert.throws(()=>state.api.apply(JSON.stringify(colors)),/changed/)
})

test('local references are resized, excluded from context and rendered only in their layout',async t=>{
  const {w,$,visit,state}=open(t,'turnaround')
  const file=$('.slot input')
  Object.defineProperty(file,'files',{value:[{type:'image/png'}]})
  file.onchange()
  await new Promise(resolve=>setImmediate(resolve))
  assert.ok($('.slot img'))
  assert.equal(state.draws[0].at(-1),1024)
  assert.equal(JSON.parse(w.localStorage.getItem(key)).images.front,'data:image/jpeg;base64,AA==')
  assert.doesNotMatch(JSON.stringify(state.api.context()),/image|base64/i)
  await $('#export-sheet').onclick()
  assert.equal(state.draws.length,2)
  assert.equal(state.export[2],'image/png')
  visit('profile')
  assert.equal($('.slot img'),null)
  await $('#export-sheet').onclick()
  assert.deepEqual(state.downloads,['character-turnaround.png','character-profile.png'])
  assert.equal(state.draws.length,2)
})
