import { test } from 'node:test'
import assert from 'node:assert/strict'
import { choices, destination, localWork, names } from '../shared/mods/clay-spaces/spaces.js'

const folder = '/Users/example/projects'
const space = { id: 'first', machine: null, name: 'Life', named: true, folder }

test('each button creates its own local space in projects', () => {
  for (const name of names) {
    assert.deepEqual(destination([], name, folder), {
      command: 'space.new', args: { name, folder, machine: '' }
    })
  }
})

test('select a matching space by ID and leave the active one alone', () => {
  assert.deepEqual(destination([{ ...space, folder: folder + '/' }], 'Life', folder),
    { command: 'space.select', args: { id: 'first' } })
  assert.equal(destination([space, { ...space, active: true, id: 'second' }], 'Life', folder), null)
})

test('ignore other folders, automatic labels and remote spaces', () => {
  for (const change of [{ folder: '/tmp' }, { machine: 'server' }, { named: false }, { name: 'Other' }]) {
    assert.equal(destination([{ ...space, ...change }], 'Life', folder).command, 'space.new')
  }
})

test('Main and Toolbox reuse Life and Meta unless a new space already exists', () => {
  assert.deepEqual(names, ['Main','Toolbox'])
  const all = [source, space, target]
  for (const [name, existing] of [['Main',space],['Toolbox',target]]) {
    assert.deepEqual(destination(all,name,folder), {command:'space.select',args:{id:existing.id}})
    const fresh = {...existing,id:'new',name}
    assert.deepEqual(destination([...all,fresh],name,folder), {command:'space.select',args:{id:'new'}})
    assert.equal(destination([...all,{...fresh,active:true}],name,folder),null)
  }
  const other = {...space,id:'third',name:'Knowledge'}
  for (const current of [space,target,other]) {
    const buttons = choices([...all,other].map(s => ({...s,active:s === current})),folder,home)
    assert.deepEqual(buttons.map(b=>b.name),current === other ? [...names,'Knowledge'] : names)
    assert.deepEqual(buttons.filter(b=>b.selected).map(b=>b.space.id),[current.id])
  }
  assert.deepEqual(choices([],folder,home).filter(b=>b.selected).map(b=>b.name),['Main'])
})

const home = '/Users/example'
const source = { ...space, id: 'base', named: false, name: '~', folder: home,
  tabs: [{ id:'first' }, { id:'shell' }, { id:'second' }] }
const target = { ...space, id:'meta', name:'Meta', tabs:[{id:'meta-shell'}] }
const config = { meta:{ source:'base', target:'meta' }, links:[{ address:'t2', created_ms:30, ticket:'clay-ui' }] }
const agents = [{ tab:'first', space:'base' }, { tab:'second', space:'base' }, { tab:'shell', space:'other' }]
const terminal = { state:'live', address:'t2', created_ms:30 }

test('Toolbox represents its own tabs and the two Home agent tabs, without changing ownership', () => {
  for (const [active, tab] of [['meta','meta-shell'], ['base','second']]) {
    const all = [target, source].map(s => ({...s, active:s.id === active,
      tabs:s.tabs.map(t=>({...t, active:t.id===tab}))}))
    const before = structuredClone(all)
    const work = localWork(all, agents, [terminal], config, home)
    assert.deepEqual(work, { source:'base', target:'meta', grouped:true,
      tabs:['first', 'second'], links: {t2:'clay-ui'} })
    const visible = all.map(s => ({ ...s, active:s.id === work.target }))
    const buttons = choices(visible, folder, home)
    assert.deepEqual(buttons.map(b=>[b.name,b.selected]), [['Main',false],['Toolbox',true]])
    assert.deepEqual(all, before)
  }
})

test('a plain Home tab stays outside both buttons and other spaces stay independent', () => {
  const base = { ...source, active:true, tabs:source.tabs.map(t=>({...t, active:t.id==='shell'})) }
  const work = localWork([base, target], agents, [], config, home)
  assert.equal(work.grouped, false)
  assert.deepEqual(choices([base,target], folder, home).map(b=>[b.name,b.selected]), [['Main',false],['Toolbox',false]])
  assert.equal(localWork([source, target, { ...space, active:true }], agents, [], config, home).grouped, false)
  assert.equal(localWork([source, { ...target, active:true }], [], [], config, home).grouped, false)
})

test('explicit mapping never falls back to other spaces when stale', () => {
  for (const all of [
    [{ ...source, machine:'elsewhere' }, target], [source, { ...target, machine:'elsewhere' }],
    [{ ...source, named:true }, target], [source, { ...target, named:false }],
    [{ ...source, folder:'/other' },target], [source,{ ...target, folder:'/other' }],
    [source, { ...target, id:'wrong' }], [source, { ...target, name:'Life' }], [source],
  ]) assert.deepEqual(localWork(all, agents, [], config, home).tabs, [])
  assert.deepEqual(localWork([source,target], agents, [], {toolbox:false, ...config}, home).tabs, [])
})

test('automatic grouping requires a unique local Home and Toolbox, with either name', () => {
  for (const name of ['Meta','Toolbox']) {
    const tools = {...target,name,active:true}
    const all = [source,space,tools]
    const work = localWork(all,agents,[],{orchestrator:{}},home)
    assert.equal(work.grouped,true)
    assert.deepEqual(work.tabs,['first','second'])
    for (const duplicate of [source,tools]) {
      const extra = {...duplicate,id:'extra',active:false}
      assert.deepEqual(localWork([...all,extra],agents,[],{},home).tabs,[])
      assert.deepEqual(localWork([...all,extra],agents,[],{toolbox:config.meta},home).tabs,work.tabs)
      assert.deepEqual(localWork([...all,{...extra,machine:'remote'}],agents,[],{},home).tabs,work.tabs)
    }
    assert.deepEqual(localWork([source,{...tools,machine:'remote'}],agents,[],{},home).tabs,[])
    assert.deepEqual(localWork([source,{...tools,folder:'/elsewhere'}],agents,[],{},home).tabs,[])
    assert.deepEqual(localWork([source,space],agents,[],{},home).tabs,[])
  }
})

test('link only live local terminals with an exact address and creation timestamp', () => {
  for (const change of [{state:'exited'}, {created_ms:31}, {address:'t12'}, {created_ms:null}]) {
    assert.deepEqual(localWork([], [], [{ ...terminal,...change }], config).links, {})
  }
  const remote = { ...terminal, address:'machine/t2' }
  assert.deepEqual(localWork([], [], [remote], {links:[{...remote,ticket:'inbox'}]}).links, {})
  assert.deepEqual(localWork([], [], [terminal], {links:[null]}).links, {})
  assert.deepEqual(localWork([], [], [terminal], config).links, {t2:'clay-ui'})
})
