import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spaceRenames} from '../webkit/mods/clay-spaces/migration.js'
const folder='/Users/demo/projects'
const life={id:'a',name:'Life',folder,named:true}
const meta={id:'b',name:'Meta',folder:folder+'/',named:true}
test('rename local project spaces in place and skip conflicts, remotes and shells',()=>{
  assert.deepEqual(spaceRenames([life,meta],folder),[{id:'a',name:'Main'},{id:'b',name:'Toolbox'}])
  assert.deepEqual(spaceRenames([life,meta,{...life,id:'c',name:'Main'},{...meta,id:'d',name:'Toolbox'}],folder),[])
  assert.deepEqual(spaceRenames([life,{...life,id:'c'}, {...meta,machine:'server'}, {...meta,folder:'/other'}, {...meta,named:false}],folder),[])
})
test('only the ready WebKit layout renames spaces, once per destination',()=>{
  const calls=[], saved=new Map()
  let ready=false, webkit=false
  const host={View:class{},spaceRenames,run:(...args)=>calls.push(args),checking:()=>false,
    props:()=>({nativePreview:webkit}),machines:()=>[{name:null,layout:ready?'ready':'loading'}],
    shared:()=> 'clay',localStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)}}
  const src=readFileSync(new URL('../webkit/mods/clay-spaces/main.js',import.meta.url),'utf8')
  const View=Function(...Object.keys(host),src.replace(/^import .*$/gm,'').replace('export default class','return class'))(...Object.values(host))
  const view=new View()
  view.migrate([life,meta],folder)
  webkit=true
  view.migrate([life,meta],folder)
  assert.equal(calls.length,0)
  ready=true
  view.migrate([life,meta],folder)
  new View().migrate([life,meta],folder)
  assert.deepEqual(calls,[['space.rename',{id:'a',name:'Main'}],['space.rename',{id:'b',name:'Toolbox'}]])
})
