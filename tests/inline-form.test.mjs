import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createInbox } from '../scripts/inbox.mjs'

// The native view code runs unchanged. Simulate only Herdr's window controls,
// using its actual Python and Node bridge against temporary requests.
function element() {
  const props = {}, children = []
  const el = new Proxy({ props, children }, { get(obj, name) {
    if (name in obj) return obj[name]
    if (name === 'when') return (condition, fn) => condition ? fn(el) : el
    if (name === 'child') return value => { children.push(value); return el }
    return (...args) => { props[name] = args; return el }
  } })
  return el
}
const walk = n => [n, ...(n.children || []).flatMap(walk)]

async function fixture(t, extras = {}) {
  const home = mkdtempSync(join(tmpdir(), 'clay-inline-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  symlinkSync(fileURLToPath(new URL('../herdr/data', import.meta.url)), join(home,'clay-data'), 'dir')
  const records = join(home, 'records')
  const box = createInbox(records)
  const data = { title:'Test', context:'Only this fixture', asker:'tester', kind:'text' }
  const first = box.ask({ ...data, ...extras, evidence: {
    metrics:[{ label:'Revenue', value:'$35' }],
    chart:[{ label:'Credit', value:6 }, { label:'Debit', value:-2 }, { label:'Flat', value:0 }],
  } }).id
  const second = box.ask(data).id
  const pending = [], calls = []
  let writes = 0
  const cx = { notify(){}, focus_handle(){return {}}, spawn(fn){pending.push(fn(cx))}, timer:{every(){}}, stop_propagation(){} }
  const host = {
    checking:()=>false, window:()=>({}), appHome:()=>home, div:element, h_flex:element, v_flex:element,
    TextareaState: { new: options => {
      let text = ''
      const events = {}
      return {
        options, set_selected_range(range){this.range=range}, focus(){events.focus({},cx)},
        value:()=>text, set_value(value){text=value; events.change({},cx)},
        on(name, handler){events[name]=handler}, blur(){events.blur({},cx)},
        release(){this.released=true},
      }
    } },
    Textarea: { new: draft => element().draft(draft) },
    writeTextFile: async (path, text, expected) => {
      assert.equal(expected, null)
      assert.equal(statSync(join(path,'..')).mode & 0o077, 0)
      writeFileSync(path, text, {flag:'wx',mode:0o600})
      writes++
    },
    exec: async (bin,args) => {
      calls.push(args.slice(3))
      assert.equal(bin,'/usr/bin/python3')
      const {status:code,stdout}=spawnSync('python3',args,
        {env:{...process.env, CLAY_INBOX_DIR:records},encoding:'utf8'})
      return {code,stdout}
    },
  }
  const js=readFileSync(new URL('../archive/clay-inbox/native/inbox.js',import.meta.url),'utf8')
    .replace(/^import .*$/gm,'').replace('export class Inbox', 'return class Inbox')
  const Inbox=Function(...Object.keys(host),js)(...Object.values(host))
  const tab=new Inbox()
  const drain=async()=>{while(pending.length)await pending.shift()}
  const nodes=()=>walk(tab.render({}))
  const find=id=>nodes().find(n=>n.props?.id?.[0]===id)
  const click=id=>find(id).props.on_click[0]({},cx)
  const reload=async()=>{tab.load(cx);await drain()}
  tab.init(cx)
  await drain()
  click('incoming-'+first)
  return {home,box,first,second,tab,cx,calls,find,click,nodes,drain,reload,host,records,writes:()=>writes}
}

test('inline text previews, drafts and explicit consent survive switches, shortcuts and duplicate clicks', async t=>{
  const {first,second,tab,cx,find,click,nodes,drain,box,calls,records,writes} = await fixture(t)
  assert.ok(nodes().includes('$35'))
  assert.ok(walk(find('chart-'+first)).includes('Debit'))
  const editor=tab.drafts.get(tab.rows.find(r=>r.id===first).revision)
  const shortcut=keystroke=>find('editor-'+first).props.on_key_down[0]({keystroke},cx)
  for(const invalid of ['  ','a'.repeat(4001)]) {
    editor.set_value(invalid)
    click('review-'+first)
    assert.equal(find('confirm-'+first),undefined)
  }
  const answer='--answer=$HOME\nהחלטה 🎨'
  editor.set_value(answer)
  shortcut('enter')
  assert.equal(find('confirm-'+first),undefined)
  shortcut('cmd-enter')
  assert.ok(nodes().includes(answer))
  const old=find('confirm-'+first).props.on_click[0]
  click('incoming-'+second)
  old({},cx)
  assert.equal(nodes().includes(answer),false)
  click('incoming-'+first)
  assert.equal(editor.value(),answer)
  click('review-'+first)
  click('edit-'+first)
  assert.equal(editor.value(),answer)
  assert.equal(writes(),0)
  assert.equal(box.count(),2)
  click('review-'+first)
  const confirm=find('confirm-'+first).props.on_click[0]
  confirm({},cx)
  confirm({},cx)
  await drain()
  assert.equal(writes(),1)
  assert.equal(editor.released,true)
  assert.equal(box.get(first).answer,answer)
  assert.equal(box.get(second).status,'pending')
  assert.deepEqual(readdirSync(join(records,first)).sort(),['decision.json','request.json'])
  assert.doesNotMatch(JSON.stringify(calls),/HOME|החלטה|Only this fixture/)
})

test('stale revision prevents the reply, invalidates its draft and cleans transient files', async t=>{
  const {first,tab,click,drain,box,host,records} = await fixture(t)
  const editor=tab.drafts.get(tab.rows.find(r=>r.id===first).revision)
  editor.set_value('Answer to the old request')
  click('review-'+first)
  const write=host.writeTextFile
  // Replace the fixture after staging but before the helper reads the answer.
  const realExec=host.exec
  const revision=tab.rows.find(r=>r.id===first).revision
  const invoke=args=>realExec('/usr/bin/python3',['-I','-B',join(host.appHome(),'clay-data/inbox/native.py'),...args])
  const stage=JSON.parse((await invoke(['native-stage',first,revision])).stdout)
  await write(stage.path,JSON.stringify({answer:'Old reply'}),null)
  const path=join(records,first,'request.json')
  const changed=JSON.parse(readFileSync(path,'utf8'))
  changed.request.title='Different question'
  writeFileSync(path,JSON.stringify(changed))
  assert.notEqual((await invoke(['native-resolve',first,revision,stage.nonce])).code,0)
  assert.deepEqual(readdirSync(join(records,first)),['request.json'])
  click('confirm-'+first)
  await drain()
  assert.equal(box.get(first).status,'pending')
  assert.equal(editor.released,true)
  assert.equal(tab.drafts.get(tab.rows.find(r=>r.id===first).revision).value(),'')
  assert.equal(tab.review,'')
})

test('only bare Tab or Use suggestion fills an empty native draft, then review and confirmation stay explicit', async t=>{
  const suggestion='Try the narrower layout.\nנבדוק 🎨'
  const {first, second, tab, cx, find, click, box, writes, drain}=await fixture(t,{suggestion})
  const draft=id=>tab.drafts.get(tab.rows.find(row=>row.id===id).revision)
  const editor=draft(first)
  assert.equal(editor.options.placeholder, suggestion)
  assert.equal(editor.value(), '')
  let prevented=0
  cx.stop_propagation=()=>{prevented++}
  const key=(id,keystroke,held=false)=>find('editor-'+id).props.on_key_down[0]({keystroke,is_held:held},cx)
  const use=find('suggestion-'+first).props.on_click[0]
  for (const chord of ['shift-tab','cmd-tab','ctrl-tab','alt-tab','enter']) key(first,chord)
  key(first,'tab',true)
  assert.equal(prevented,0)
  assert.equal(editor.value(),'')
  click('incoming-'+second)
  use({},cx)
  key(second,'tab')
  assert.equal(prevented,0)
  assert.equal(draft(second).value(),'')
  assert.equal(editor.value(),'')
  click('incoming-'+first)
  key(first,'tab')
  assert.equal(prevented,1)
  assert.equal(editor.value(),suggestion)
  assert.deepEqual(editor.range,{start:suggestion.length,end:suggestion.length})
  assert.ok(tab.focused)
  assert.equal(find('suggestion-'+first),undefined)
  assert.equal(find('confirm-'+first),undefined)
  editor.set_value(' ')
  key(first,'tab')
  use({},cx)
  assert.equal(prevented,1)
  assert.equal(editor.value(),' ')
  editor.set_value('')
  click('suggestion-'+first)
  assert.equal(editor.value(),suggestion)
  assert.equal(writes(),0)
  assert.equal(box.get(first).status,'pending')
  editor.set_value('My own version')
  click('review-'+first)
  assert.equal(writes(),0)
  click('confirm-'+first)
  await drain()
  assert.equal(box.get(first).answer,'My own version')
})
