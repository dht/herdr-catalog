import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

test('Company shortcut selects a local single pane, ignores names and prevents duplicate opens',()=>{
  const source=readFileSync(new URL('../shared/mods/clay-tabs/main.js',import.meta.url),'utf8')
    .replace(/^import .*$/gm,'').replace('export function tabStrip','function tabStrip')
    .replace('export default class Tabs','return class Tabs')
  const calls=[], notices=[]
  const current={active:true,id:'home',tabs:[{id:'split',name:'Company',panes:2},{id:'shell',name:'Company',panes:1}]}
  const panes=[{tab:'split',mod:'local-company'},{tab:'other',mod:'local-company'}]
  const Tabs=Function('View','spaces','panes','run','notify',source)(class {},()=>[current],()=>panes,
    (...args)=>calls.push(args),msg=>notices.push(msg))
  const tabs=new Tabs()
  tabs.openCompany()
  tabs.openCompany()
  assert.deepEqual(calls.splice(0),[['tab.new',{name:'Command Center',mod:'local-company'}]])
  current.tabs.push({id:'city',name:'Renamed',panes:1})
  panes.push({tab:'city',mod:'local-company'})
  tabs.openCompany()
  assert.deepEqual(calls.splice(0),[['tab.select',{id:'city'}]])
  tabs.openSQLite()
  tabs.openSQLite()
  assert.deepEqual(calls.splice(0),[['tab.new',{name:'SQLite',mod:'local-sqlite'}]])
  current.tabs.push({id:'reader',name:'Data',panes:1})
  panes.push({tab:'reader',mod:'local-sqlite'})
  tabs.openSQLite()
  assert.deepEqual(calls.splice(0),[['tab.select',{id:'reader'}]])
  current.machine='remote'
  tabs.openCompany()
  assert.equal(notices.length,1)
  assert.deepEqual(calls,[])
})
