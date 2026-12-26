"""Exercise the unpacked WebKit library without touching either desktop profile."""
import importlib.util
import json
import subprocess
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase


CATALOG = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("webkit", CATALOG / "projects/herdr-tabs/native/webkit_profile.py")
profile = importlib.util.module_from_spec(spec)
spec.loader.exec_module(profile)
MAIN = "mods/clay-library/main.js"

# Resolve local imports through Node itself. Only the three native modules are
# simulated. Image paths resolve from the profile root, as in gpui-kit.
RENDER = r"""
import { registerHooks } from 'node:module'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => JSON.parse(readFileSync(path, 'utf8'))
const assets = new Set()
function element() {
  const n = new Proxy({children:[], props:{}}, {get(obj, key) {
    if (key in obj) return obj[key]
    if (key === 'child') return child => { obj.children.push(child); return n }
    if (key === 'when') return (condition, fn) => condition ? fn(n) : n
    return x => { obj.props[key] = x; return n }
  }})
  return n
}
Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null,setItem(){}}})
globalThis.element = element
globalThis.picture = path => {
  assert.match(path, /^mods\/clay-library\/avatar-[a-z0-9-]+\.png$/)
  assert.equal(readFileSync(path).readUInt32BE(0),0x89504e47)
  assets.add(path)
  return element()
}
const host = {
  'gpui-kit': 'export class View {} export const div=globalThis.element,svg=div,image=globalThis.picture',
  'gpui-base': 'export const h_flex=globalThis.element,v_flex=h_flex,Input={new:h_flex},InputState={new:()=>({value:()=>"",on(){}})},Textarea=Input,TextareaState=InputState',
  'herdr': `export const appHome=()=>'.',spaces=()=>[{active:true,id:"main",tabs:[{id:1,active:true,panes:1}]}],
    panes=()=>[{tab:1,mod:globalThis.activePane}], notify=()=>{},theme=()=>globalThis.colors,
    checking=()=>true, settings=()=>({zoom:1}), exec=null, home=null, run=null`
}
registerHooks({resolve(name, context, next) {
  return Object.hasOwn(host,name)
    ? {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(host[name])}
    : next(name, context)
}})
const {default:Library} = await import('./mods/clay-library/main.js')
const flatten = n => [n,...(n.children ?? []).flatMap(flatten)]
for (const name of ['dark-2026','slack-purple']) {
  const theme = read('themes/'+name+'.json')
  globalThis.colors = {...theme.colors, foreground:theme.foreground}
  globalThis.activePane = 'local-company'
  const view = new Library()
  const cx = {notify(){},timer:{every(){}}}
  view.init({},cx)
  assert.deepEqual(view.catalog, read('mods/clay-library/catalog.json'))
  for (const mode of ['list','grid']) {
    const get = (nodes,id) => nodes.find(n=>n.props?.id==='library-'+id).props
    get(flatten(view.render()),'view-'+mode).on_click({}, {notify(){}})
    assets.clear()
    const nodes = flatten(view.render())
    assert.equal(assets.size,11)
    assert.ok(nodes.includes('Agent library'))
    assert.ok(!nodes.includes('Brief template'))
    assert.equal(get(nodes,'view-'+mode).aria_selected,true)
    assert.equal(get(nodes,'view-'+mode).bg,theme.colors.selected)
    assert.equal(get(nodes,'item-'+view.catalog[0].id).border_color,theme.colors.accent)
    assert.equal(get(nodes,'item-'+view.catalog[1].id).bg,theme.colors.surface)
    for (const {props} of nodes) {
      for (const key of ['bg','text_color','border_color']) {
        if (props && key in props) assert.match(props[key],/^#[a-f0-9]{6}$/i)
      }
    }
  }
  globalThis.activePane = 'local-sqlite'
  for (const mode of ['list','grid']) {
    const toggle = flatten(view.render(cx)).find(n=>n.props?.id==='library-view-'+mode)
    toggle.props.on_click({},cx)
    assets.clear()
    const apps = flatten(view.render(cx))
    assert.equal(assets.size,7)
    assert.ok(apps.includes('App library') && apps.includes(mode==='grid'?'Write':'Write a post'))
    assert.ok(!apps.includes('Agent library'))
  }
  globalThis.activePane = 'local-company'
  assert.ok(flatten(view.render(cx)).includes('Agent library'))
}
"""


class WebKitLibrary(TestCase):
    def test_upgrade_text_library_and_render_both_modes(self):
        with TemporaryDirectory() as temp:
            root = Path(temp).resolve() / "herdr-webkit-lab"
            app = root / "app"
            wanted = profile.files(root)
            old = b'export default class Library { render() { return "Agent library" } }'
            for name, content in wanted.items():
                if name.startswith("mods/clay-library/avatar") or name.endswith(("/purposes.js", "/focus.js", "/widgets.js", ".html")):
                    continue
                dest = app / name
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(old if name == MAIN else content)
            (root / "catalog-files.json").write_text(json.dumps({MAIN: profile.digest(old)}))
            (app / "themes").mkdir()
            for theme in ("dark-2026.json", "slack-purple.json"):
                (app / "themes" / theme).write_bytes((CATALOG / "shared/themes" / theme).read_bytes())

            with redirect_stdout(StringIO()):
                self.assertFalse(profile.update(root))
                self.assertEqual((app / MAIN).read_bytes(), old)
                self.assertTrue(profile.update(root, apply=True))
                self.assertTrue(profile.update(root))
            self.assertEqual((next(root.glob("before-webkit-ui-*")) / MAIN).read_bytes(), old)
            library = (app / MAIN).parent
            self.assertEqual((app / MAIN).read_bytes(), wanted[MAIN])
            self.assertIn('./avatars.js', (app / MAIN).read_text())
            portraits = list(library.glob("avatar-*.png"))
            self.assertEqual(len(portraits), 18)
            for portrait in portraits:
                self.assertEqual(portrait.read_bytes()[16:24], bytes.fromhex("000000a0000000a0"))
            subprocess.run(["node", "--input-type=module", "-"], input=RENDER, text=True,
                           cwd=app, check=True, timeout=15)
