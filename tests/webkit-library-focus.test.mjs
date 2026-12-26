import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

function fixture() {
  const state = {spaces:[], panes:[]}
  const reads = new Set()
  const read = key => { reads.add(key); return state[key] }
  const code = readFileSync(new URL('../webkit/mods/clay-library/focus.js',import.meta.url),'utf8')
    .replace(/^import .*$/gm,'').replaceAll('export function ','function ')
  const api = Function('spaces','panes',code+'\nreturn {watchFocus,commandCenterFocused}')(
    ()=>read('spaces'),()=>read('panes'))
  return {...api, state, reads}
}

test('startup subscribes to both live snapshots before restoration, including a late native pane',()=>{
  const {watchFocus,commandCenterFocused,state,reads} = fixture()
  watchFocus({})
  assert.deepEqual([...reads].sort(),['panes','spaces'])
  assert.equal(commandCenterFocused(),false)
  state.spaces=[{active:true,machine:null,tabs:[]}]
  assert.equal(commandCenterFocused(),false)
  state.spaces[0].tabs=[{id:'cc',active:true,panes:1}]
  assert.equal(commandCenterFocused(),false)
  state.panes=[{tab:'cc',mod:'local-company',focused:true}]
  assert.equal(commandCenterFocused(),true)
  state.panes[0].focused=false // typing into Library, selecting a flavor or clicking a control
  assert.equal(commandCenterFocused(),true)
  state.panes=[]
  assert.equal(commandCenterFocused(),false)
})

test('only the active local Command Center qualifies, independent of titles or retained tab focus',()=>{
  const {commandCenterFocused,state} = fixture()
  const cc={id:'cc',active:true,panes:1,name:'Renamed'}
  const other={id:'other',active:false,panes:1,name:'Command Center'}
  const home={active:true,tabs:[cc,other],machine:null}
  const second={active:false,tabs:[{id:'terminal',active:true,panes:1}]}
  state.spaces=[home,second]
  state.panes=[{tab:'cc',mod:'local-company',focused:false},{tab:'other',mod:'local-sqlite',focused:true}]
  assert.equal(commandCenterFocused(),true)
  for (const mod of ['local-webkit','local-gantt','local-scenes','local-sqlite',undefined]) {
    state.panes[1].mod=mod
    cc.active=false
    other.active=true
    assert.equal(commandCenterFocused(),false)
  }
  cc.active=true
  other.active=false
  home.active=false
  second.active=true
  assert.equal(commandCenterFocused(),false)
  second.active=false
  home.active=true
  home.machine='remote'
  assert.equal(commandCenterFocused(),false)
  home.machine=null
  cc.panes=2
  assert.equal(commandCenterFocused(),false)
  cc.panes=1
  assert.equal(commandCenterFocused(),true)
})
