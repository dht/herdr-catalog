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

test('Home stays reachable after switching and exactly one choice represents the actual space', () => {
  const home = '/Users/example'
  const base = { ...space, id: 'home', name: '~', named: false, folder: home }
  const all = [base, space, { ...space, id: 'meta', name: 'Meta' }, { ...space, id: 'third', name: 'Knowledge' }]
  for (const current of all) {
    const buttons = choices(all.map(s => ({...s, active:s === current})), folder, home)
    assert.deepEqual(buttons.slice(0,3).map(b => b.name), ['Meta', 'Life', 'Home'])
    assert.deepEqual(buttons.filter(b => b.selected).map(b => b.space.id), [current.id])
  }
  assert.deepEqual(choices([], folder, home).filter(b => b.selected).map(b => b.name), ['Meta'])
})

const home = '/Users/example'
const source = { ...space, id: 'base', named: false, name: '~', folder: home,
  tabs: [{ id:'first' }, { id:'shell' }, { id:'second' }] }
const target = { ...space, id:'meta', name:'Meta', tabs:[{id:'meta-shell'}] }
const config = { meta:{ source:'base', target:'meta' }, links:[{ address:'t2', created_ms:30, ticket:'clay-ui' }] }
const agents = [{ tab:'first', space:'base' }, { tab:'second', space:'base' }, { tab:'shell', space:'other' }]
const terminal = { state:'live', address:'t2', created_ms:30 }

test('Meta represents its own tabs and the two Home agent tabs, without changing ownership', () => {
  for (const [active, tab] of [['meta','meta-shell'], ['base','second']]) {
    const all = [target, source].map(s => ({...s, active:s.id === active,
      tabs:s.tabs.map(t=>({...t, active:t.id===tab}))}))
    const before = structuredClone(all)
    const work = localWork(all, agents, [terminal], config, home)
    assert.deepEqual(work, { source:'base', target:'meta', grouped:true,
      tabs:['first', 'second'], links: {t2:'clay-ui'} })
    const visible = all.map(s => ({ ...s, active:s.id === work.target }))
    const buttons = choices(visible, folder, home, work.source)
    assert.deepEqual(buttons.map(b=>[b.name,b.selected]), [['Meta',true],['Life',false]])
    assert.deepEqual(all, before)
  }
})

test('a plain Home tab keeps its Home button and other spaces stay independent', () => {
  const base = { ...source, active:true, tabs:source.tabs.map(t=>({...t, active:t.id==='shell'})) }
  const work = localWork([base, target], agents, [], config, home)
  assert.equal(work.grouped, false)
  assert.deepEqual(choices([base,target], folder, home, work.source).filter(b=>b.selected).map(b=>b.name), ['Home'])
  assert.equal(localWork([source, target, { ...space, active:true }], agents, [], config, home).grouped, false)
  assert.equal(localWork([source, { ...target, active:true }], [], [], config, home).grouped, false)
})

test('only the configured unnamed local home and named Meta in projects can be grouped', () => {
  for (const all of [
    [{ ...source, machine:'elsewhere' }, target], [source, { ...target, machine:'elsewhere' }],
    [{ ...source, named:true }, target], [source, { ...target, named:false }],
    [{ ...source, folder:'/other' },target], [source,{ ...target, folder:'/other' }],
    [source, { ...target, id:'wrong' }], [source, { ...target, name:'Life' }], [source],
  ]) assert.deepEqual(localWork(all, agents, [], config, home).tabs, [])
  assert.deepEqual(localWork([source,target], agents, [], {}, home).tabs, [])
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
