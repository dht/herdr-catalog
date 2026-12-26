import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import * as library from '../shared/mods/clay-library/library.js'

const read = file => readFileSync(new URL('../shared/mods/clay-library/' + file, import.meta.url), 'utf8')
const catalog = library.parseCatalog(read('catalog.json'))
const ids = (...args) => library.search(catalog, ...args).map(item => item.id)

test('fuzzy search supports ordered letters, mixed tags and category filters', () => {
  assert.equal(ids('GrlDcs')[0], 'grill-with-docs')
  assert.equal(ids('spwrs tdd')[0], 'superpowers-inspired')
  assert.equal(ids('PR-rv')[0], 'pr-reviewer')
  assert.equal(ids('swarm 50')[0], 'roster-size')
  assert.equal(ids('test', 'role')[0], 'tester')
  assert.equal(ids('test', 'workflow')[0], 'superpowers-inspired')
  assert.deepEqual(ids('PR reviewer', 'experiment'), [])
  assert.deepEqual(ids('notfoundxxxx'), [])
})

test('relevance outranks stars, recent use and catalog order', () => {
  const favorites = ['superpowers-inspired']
  const recent = ['grill-with-docs', 'builder']
  assert.deepEqual(ids('', 'all', favorites, recent).slice(0,4), [...favorites, ...recent, 'pr-reviewer'])
  assert.equal(ids('test', 'all', favorites, recent)[0], 'tester')
  assert.deepEqual(ids(''), catalog.map(item => item.id))
})

test('catalog rejects duplicate or invalid IDs, executable fields and hidden control characters', () => {
  for (const patch of [{id:'../test'}, {kind:'unknown'}, {command:'no'}, {name:'test\u202e'},
    {tags:[123]}, {brief:''}, {tags:[]}]) {
    assert.throws(() => library.parseCatalog(JSON.stringify([{...catalog[0],...patch}])))
  }
  assert.throws(() => library.parseCatalog(JSON.stringify([catalog[0],catalog[0]])))
  assert.throws(() => library.parseCatalog(null))
})

function element() {
  const bindings = {}, children = []
  const node = new Proxy({bindings, children}, {get(obj, key) {
    if (key in obj) return obj[key]
    if (key === 'child') return item => { children.push(item); return node }
    if (key === 'when') return (enabled, fn) => enabled ? fn(node) : node
    return (...args) => {bindings[key] = args; return node}
  }})
  return node
}
const flatten = node => [node, ...(node.children ?? []).flatMap(flatten)]

function makeLibrary({InputState, localStorage, ...herdr}) {
  const host = {...library, Connections:class {init(){} render(){return element()}}, View:class {}, Input:{new:element}, h_flex:element, v_flex:element, div:element, InputState, localStorage}
  const Library = Function('herdr', ...Object.keys(host), read('main.js')
    .replace(/^import .*$/gm,'').replace('export default class','return class'))(herdr, ...Object.values(host))
  return new Library()
}

test('only a WebKit template press arms a drag, and regular selection works in either host', () => {
  for (const supported of [false, true]) {
    const calls = []
    const view = makeLibrary(supported ? {beginLibraryDrag: (...args) => calls.push(args)} : {})
    const item = catalog[0]
    const row = flatten(view.row({}, item, false))
    const button = id => row.find(n => n.bindings?.id?.[0] === 'library-' + id + '-' + item.id).bindings
    const template = button('item')
    assert.equal(button('star').on_mouse_down, undefined)
    assert.equal(template.tooltip[0].includes('Drag onto a site in Command Center'), supported)
    if (supported) {
      assert.equal(template.on_mouse_down[0], 'left')
      template.on_mouse_down[1]()
      assert.deepEqual(calls, [[item.id]])
      assert.equal(view.selected, '')
    } else assert.equal(template.on_mouse_down, undefined)
    template.on_click[0]({}, {notify(){}})
    assert.equal(view.selected, item.id)
    assert.equal(calls.length, Number(supported))
  }
})

test('the native library previews text, saves only IDs and copies on explicit request', async () => {
  let source = read('catalog.json'), pending, value = ''
  const events = {}, prefs = new Map(), copied = []
  const input = {value: () => value, on(name, fn){events[name] = fn}, focus(){}, set_value(v){value = v}}
  const host = {
    InputState:{new:()=>input}, checking:()=>false, theme:()=>({}),
    appHome:()=>'/demo', localStorage:{getItem:k=>prefs.get(k),setItem:(k,v)=>prefs.set(k,v)},
    readTextFile:async file => {assert.equal(file, '/demo/mods/clay-library/catalog.json');return source}
  }
  const cx = {spawn(fn){pending=fn(this)},notify(){},timer:{after(){}},write_to_clipboard:text=>copied.push(text)}
  const view = makeLibrary(host)
  const list = () => flatten(view.render())
  const click = id => list().find(n=>n.bindings?.id?.[0]==='library-'+id).bindings.on_click[0]({},cx)
  view.init({},cx)
  await pending
  click('filter-workflow')
  value='spwrs'
  events.change({},cx)
  click('star-superpowers-inspired')
  click('clear')
  click('item-grill-with-docs')
  const expected = catalog.find(item=>item.id==='grill-with-docs').brief
  assert.ok(list().includes(expected))
  assert.deepEqual(copied,[])
  click('copy')
  assert.deepEqual(copied,[expected])
  assert.deepEqual([...prefs.values()].map(v=>JSON.parse(v)),[['superpowers-inspired'],['grill-with-docs']])
  source='{}'
  click('reload')
  await pending
  assert.ok(view.failed)
  assert.ok(list().includes(expected))
  assert.deepEqual(copied,[expected])
})

test('Copy brief uses a thin themed outline and keeps feedback until the latest copy expires', () => {
  const theme = {accent:'#dfb3ff', done:'#59dfad', foreground:'#f4edf8', hover:'#50245b'}
  const view = makeLibrary({localStorage:{setItem(){}}})
  const button = () => flatten(view.preview(theme, catalog[0])).find(n => n.bindings?.id?.[0] === 'library-copy')
  const timers = []
  const cx = {notify(){}, write_to_clipboard(){}, timer:{after:(_ms, fn) => timers.push(fn)}}
  const initial = button().bindings
  assert.deepEqual(initial.h, [30])
  assert.deepEqual(initial.border, [1])
  assert.deepEqual(initial.border_color, [theme.accent])
  assert.deepEqual(initial.text_color, [theme.foreground])
  assert.equal(initial.bg, undefined)
  const hover = initial.hover[0](element()).bindings
  assert.deepEqual(hover.bg, [theme.hover])
  assert.deepEqual(hover.text_color, [theme.foreground])
  initial.on_click[0]({},cx)
  button().bindings.on_click[0]({},cx)
  timers[0](cx)
  assert.deepEqual(button().children, ['Copied ✓'])
  assert.deepEqual(button().bindings.border_color, [theme.done])
  timers[1](cx)
  assert.deepEqual(button().children, ['Copy brief'])
  assert.deepEqual(button().bindings.border_color, [theme.accent])
})
