import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
const {JSDOM}=createRequire(new URL('../projects/scene/package.json',import.meta.url))('jsdom')
const html=readFileSync(new URL('../webkit/mods/clay-library/post-tools.html',import.meta.url),'utf8')

function open(t,mode='short-post',hasAssistant=true){
  const {window:w}=new JSDOM(html,{url:'http://localhost/post#'+mode,runScripts:'outside-only'})
  t.after(()=>w.close())
  const $=selector=>w.document.querySelector(selector)
  const editor=i=>w.document.querySelectorAll('textarea')[i]
  const state={calls:0,clipboard:[]}
  if(hasAssistant)w.appAssistant={register(api){state.api=api},focus(){state.calls++}}
  w.navigator.clipboard={async writeText(text){state.clipboard.push(text)}}
  w.eval($('script').textContent)
  function type(i,text){const el=editor(i);el.focus();el.value=text;el.oninput()}
  function visit(mode){w.location.hash=mode;w.dispatchEvent(new w.Event('hashchange'))}
  return {w,$,editor,state,type,visit}
}

test('a proposal targets only the selected paragraph and applies only on review, with undo',t=>{
  const {$,editor,state,type}=open(t)
  type(0,'First')
  $('#add-block').click()
  type(1,'Second')
  $('.ask').click()
  assert.equal(state.calls,1)
  assert.equal(state.api.context().text,'First')
  assert.equal(editor(0).value,'First')
  state.api.apply('Revised')
  assert.equal(editor(0).value,'Revised')
  assert.equal(editor(1).value,'Second')
  $('#undo-edit').click()
  assert.equal(editor(0).value,'First')
  assert.equal(editor(1).value,'Second')
})

test('draft changes and mode switches invalidate a pending proposal',t=>{
  const {state,type,visit,editor}=open(t)
  type(0,'Original')
  state.api.context()
  type(0,'Manual change')
  assert.throws(()=>state.api.apply('Stale'),/changed/)
  state.api.context()
  visit('long-form')
  assert.throws(()=>state.api.apply('Stale'),/changed/)
  assert.equal(editor(0).placeholder,'Give your piece a title')
  visit('short-post')
  assert.equal(editor(0).value,'Manual change')
})

test('Enter splits the thread, numbered output copies and persists without assistant',async t=>{
  const {w,$,editor,state,type}=open(t,'thread',false)
  assert.equal($('.ask').hidden,true)
  type(0,'FirstSecond')
  editor(0).setSelectionRange(5,5)
  editor(0).dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter'}))
  $('#number-posts').click()
  await $('#copy-output').onclick()
  assert.deepEqual(state.clipboard,['1/2 First\n\n2/2 Second'])
  assert.deepEqual(JSON.parse(w.localStorage.getItem('clay.write-post.v1.thread')),{lines:['First','Second'],numbered:true})
  editor(1).dispatchEvent(new w.KeyboardEvent('keydown',{key:'Backspace'}))
  assert.equal(editor(0).value,'FirstSecond')
})

test('conflicting tab saves leave the newer local data intact',t=>{
  const {w,$,type}=open(t)
  type(0,'Original')
  const other=JSON.stringify({lines:['Newer text'],numbered:false})
  w.localStorage.setItem('clay.write-post.v1.short-post',other)
  type(0,'In-memory edit')
  assert.equal(w.localStorage.getItem('clay.write-post.v1.short-post'),other)
  assert.match($('#save-state').textContent,/another tab/)
})

test('the shared review panel previews the chosen paragraph and waits for explicit Apply',async t=>{
  const {window:w}=new JSDOM(html,{url:'http://localhost/post#short-post',runScripts:'outside-only'})
  t.after(()=>w.close())
  const assistant=readFileSync(new URL('../projects/scene/server/app-assistant.js',import.meta.url),'utf8')
  w.eval('('+assistant+')("fixture")')
  const calls=[]
  w.studioRequest=async(action,data)=>{calls.push({action,data});return {replacement:'A revised paragraph.'}}
  const panel=w.document.body.lastElementChild.shadowRoot
  w.eval(w.document.querySelector('script').textContent)
  const editor=w.document.querySelector('#blocks textarea')
  editor.value='Original.';editor.oninput()
  w.document.querySelector('.ask').click()
  panel.getElementById('prompt').value='Shorten'
  panel.getElementById('preview').click()
  assert.equal(panel.getElementById('current').textContent,'Original.')
  assert.equal(calls.length,0)
  await panel.getElementById('send').onclick()
  assert.equal(calls.length,1)
  assert.equal(calls[0].action,'revise')
  assert.equal(w.document.querySelector('#blocks textarea').value,'Original.')
  panel.getElementById('apply').click()
  assert.equal(w.document.querySelector('#blocks textarea').value,'A revised paragraph.')
  w.document.getElementById('undo-edit').click()
  assert.equal(w.document.querySelector('#blocks textarea').value,'Original.')
})
