import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { overview, descendants, spaceOverview, childSummary, withActivity, focusAction, treeRows, pruneSnapshot } from '../shared/mods/clay-agents/model.js'

const terminal = (address, created_ms, parent, status) => ({
  address, created_ms, parent, status, state: 'live'
})
const ids = entries => entries.map(e => e.address)
const example = [
  terminal('t2', 300, null, 'blocked'),
  terminal('t5', 100, null, 'idle'),
  terminal('t6', 230, 't5', 'working'),
  terminal('t9', 210, 't5'),
  terminal('t12', 260, 't9', 'idle'),
  { ...terminal('t7', 180, 't5', 'done'), state: 'finished' }
]

test('oldest first, independent of status, pins and last change', () => {
  for (const status of ['working', 'blocked', 'idle']) {
    const model = overview(example, [
      { address: 't2', status, pinned: true, seq: 88, since: 60 },
      { address: 't6', status: 'idle' }
    ], [], [], { terminal: 't5' })
    assert.deepEqual(ids(model.roots), ['t5', 't2'])
    assert.deepEqual(ids(descendants(model.selected)), ['t9', 't12', 't6'])
    assert.deepEqual(descendants(model.selected).map(e => e.agent), [false, true, true])
    assert.equal(model.selected.children[0].status, 'unknown')
    assert.equal(model.selected.children[1].status, 'idle')
  }
})

test('terminal numbers break ties and missing timestamps follow known ones', () => {
  const list = ['t10', 't2', 'remote/t2', 't20'].map(address => ({ address }))
  const model = overview([terminal('t20', 500)], list, [], [], null)
  assert.deepEqual(ids(model.roots), ['t20', 'remote/t2', 't2', 't10'])
})

test('recover missing parents, cycles and agent children of plain shells', () => {
  const model = overview([
    terminal('t1', 1, 't2', 'idle'), terminal('t2', 2, 't1', 'error'),
    terminal('t3', 3, 'gone', 'working'), terminal('t4', 4),
    terminal('t5', 5, 't4', 'idle')
  ], [], [], [], { shown: 't2', terminal: 't1' })
  assert.deepEqual(ids(model.roots), ['t1', 't3', 't5'])
  assert.deepEqual(ids(descendants(model.roots[0])), ['t2'])
  assert.equal(model.selected.status, 'blocked')
})

test('focused pane, peek and mod have independent summaries', () => {
  const tabs = [{ id: 'a', name: 'Build Clay sidebar', named: true }]
  const panes = [{ tab: 'a', terminal: 't5', pane: 'p', title: 'Align the usage card' },
    { tab: 'a', pane: 'q', mod: 'notes' }]
  const get = focus => overview(example, [], panes, tabs, { tab: 'a', pane: 'p', ...focus })
  const main = get({ terminal: 't5' }).selected
  assert.equal(main.purpose, 'Build Clay sidebar')
  assert.equal(main.summary, 'Align the usage card')
  assert.equal(get({ terminal: 't5', shown: 't9' }).selected.address, 't9')
  assert.equal(get({ pane: 'q' }).selected, undefined)
  assert.equal(get({ pane: 'q' }).fallback, 'notes')
})

test('explicit labels override generic titles without including arguments', () => {
  const t = { ...terminal('t1', 1, null, 'working'), title: 'Codex', argv: ['do not display'],
    labels: { 'clay.purpose': 'Research Hebrew journal transcription tools', 'clay.summary': 'Compare local models.' } }
  const { selected } = overview([t], [], [], [], { terminal: 't1' })
  assert.equal(selected.purpose, 'Research Hebrew journal transcription')
  assert.equal(selected.summary, 'Compare local models.')
  assert.ok(!JSON.stringify(selected).includes('do not display'))
})

test('Activity spans only the work column and preserves the full-height sidebar', () => {
  const layout = JSON.parse(readFileSync(new URL('../layouts/clay/layout.json', import.meta.url)))
  assert.equal(layout.type, 'column')
  assert.equal(layout.children.length, 1)
  const [workspace] = layout.children
  assert.equal(workspace.type, 'row')
  assert.deepEqual(workspace.children.map(c => c.id), ['sidebar', 'work', 'clay-library'])
  assert.equal(workspace.children[2].content.mod, 'clay-library')
  const work = workspace.children[1]
  assert.equal(work.type, 'column')
  assert.deepEqual(work.children.map(c => c.id), ['tabs', 'work-body', 'work-bottom', 'clay-activity'])
  const activity = work.children.at(-1)
  assert.equal(activity.hidden, true)
  assert.deepEqual(activity.content, {mod: 'clay-board', props: {part: 'activity'}})
  for(const variant of [layout,JSON.parse(readFileSync(new URL('../layouts/clay/webkit.json', import.meta.url)))]) {
    const columns = variant.children[0].children
    const footer = columns.find(c=>c.id==='work').children.find(c=>c.id==='work-bottom')
    assert.deepEqual(footer.content,{mod:'clay-status'})
    assert.equal(footer.size.px,30)
    const left = columns.find(item => item.id === 'sidebar').children
    assert.ok(!left.some(item=>item.id==='mac-free-space' || item.content?.props?.part==='disk'))
    const usage = left.findIndex(item => item.id === 'codex-usage')
    assert.deepEqual(left.slice(usage - 2, usage + 1).map(item => item.content), [
      { mod: 'clay-agents', props: { part: 'tree' } },
      { mod: 'clay-agents', props: { part: 'focus' } },
      { mod: 'clay-usage' }
    ])
    assert.equal(left[usage-2].size.weight,1)
    assert.equal(left[usage].size.px,106)
  }
})

test('the current space owns the tree, including unassigned descendants only', () => {
  const spaces = [{ id: 'life', tabs: [{ id: 'one' }], active: true },
    { id: 'meta', tabs: [{ id: 'two' }], active: false }]
  const agents = [{ address: 't5', space: 'life', tab: 'one' },
    { address: 't6', space: 'meta', tab: 'two' }]
  const focus = { terminal: 't5' }
  const life = spaceOverview(example, agents, [], spaces, focus)
  assert.deepEqual(ids(life.roots), ['t5'])
  assert.deepEqual(ids(descendants(life.selected)), ['t9', 't12'])
  const meta = spaceOverview(example, agents, [], spaces.map(s => ({ ...s, active: !s.active })), focus)
  assert.deepEqual(ids(meta.roots), ['t6'])
  assert.equal(meta.selected, undefined)
  assert.deepEqual(spaceOverview(example, agents, [], [], focus).roots, [])
})

test('remote labels stay scoped and the current pane takes priority over stale labels', () => {
  const spaces = [{ id: 'sp', tabs: [{ id: 'tab' }], active: true }]
  const labels = { 'herdr.space': 'sp' }
  const terms = [{ ...terminal('remote/t1', 1, null, 'idle'), labels },
    { ...terminal('t2', 2, null, 'working'), labels: { 'herdr.space': 'stale' } },
    terminal('t3', 3, 't2', 'idle')]
  const result = spaceOverview(terms, [], [{ terminal: 't2', tab: 'tab' }], spaces, {})
  assert.deepEqual(ids(result.roots), ['t2'])
  assert.deepEqual(ids(result.roots[0].children), ['t3'])
})

test('Codex child metadata joins only its owner, preserves depth and hides zero counts', () => {
  const agents = [{ address:'t1', app:'codex', pane:'p', space:'home' }, {address:'t2',app:'omp',space:'home'}]
  const agent = { owner:'t1', id:'one', kind:'agent', name:'scene', status:'done', created_ms:30 }
  const records = [agent, {...agent, id:'two', parent:'one', name:'test', created_ms:50},
    {...agent, id:'command', kind:'task', status:'working', created_ms:40},
    {...agent, owner:'t2'}, {...agent, owner:'unmapped'}]
  const all = withActivity([], agents, records)
  assert.equal(all.length, 3)
  const { selected } = spaceOverview(all, agents, [], [{ id:'home', active:true, tabs:[] }], {terminal:'t1'})
  const children = descendants(selected)
  assert.deepEqual(children.map(item => item.internal), ['agent','agent','task'])
  assert.ok(children.every(item => item.pane === 'p'))
  assert.equal(children[0].children[0].label, 'test')
  assert.equal(childSummary(children), '2 subagents · 1 task')
  assert.equal(childSummary(children.slice(-1)), '1 task')
  assert.equal(childSummary([]), '')
})

test('tree guides span middle sibling subtrees and end at last children', () => {
  const { roots } = overview(example, [], [], [], null)
  const rows = closed => treeRows(roots, e => e.address === closed).map(r => [r.entry.address, r.guides, r.closed])
  assert.deepEqual(rows(), [
    ['t5', [], false], ['t9', [true], false], ['t12', [true, false], false],
    ['t6', [false], false], ['t2', [], false]
  ])
  assert.deepEqual(rows('t9'), [
    ['t5', [], false], ['t9', [true], true], ['t6', [false], false], ['t2', [], false]
  ])
})

test('an older descendant of a damaged cycle still appears once', () => {
  const { roots } = overview([terminal('t3', 1, 't2', 'idle'), terminal('t2', 3, 't1', 'idle'),
    terminal('t1', 2, 't2', 'idle')], [], [], [], null)
  assert.deepEqual(treeRows(roots, () => false).map(r => r.entry.address), ['t1', 't2', 't3'])
})

test('internal child previews never send a terminal command', () => {
  const agents = [{ address: 't4', app: 'codex', pane: 'p' }]
  const children = withActivity([], agents, [{ owner: 't4', id: 'job', kind: 'task', status: 'working' }])
  const item = overview(children, agents, [], [], null).roots[0].children[0]
  assert.equal(focusAction(item), null)
  assert.equal(focusAction({ ...item, pane: null }), null)
  assert.equal(focusAction({ ...item, owner: null }), null)
  assert.deepEqual(focusAction({ address: 'remote/t5' }), { command: 'terminal.peek', terminal: 'remote/t5' })
})

test('Meta includes only linked home tabs and their children across focus changes', () => {
  const work = { source: 'home', target: 'meta', grouped: true, tabs: ['source', 'stale', 'other'] }
  const agents = [{ address: 't1', tab: 'source', space: 'home' },
    { address: 't2', tab: 'target', space: 'meta' }, { address:'t3', tab: 'other', space: 'life' }]
  const terms = [terminal('t1', 1, null, 'working'), terminal('t2', 2, null, 'idle'),
    terminal('t3', 3, null, 'idle'), terminal('t4', 4, 't1', 'done'),
    { ...terminal('t5', 5, null, 'working'), labels: { 'herdr.space':'home', 'herdr.tab':'source' } }]
  function get(active, tab, shared = work) {
    const spaces = [{ id: 'meta', tabs: [{ id: 'target' }] },
      { id: 'home', tabs: [{id: 'source', active: tab === 'source'}, { id: 'shell', active: tab === 'shell' }] },
      { id: 'life', tabs: [{ id: 'other' }] }].map(s => ({ ...s, active: s.id === active }))
    return spaceOverview(terms, agents, [], spaces, { terminal: 't1' }, shared)
  }
  for (const model of [get('meta'), get('home','source')]) {
    assert.deepEqual(ids(model.roots), ['t1','t2','t5'])
    assert.deepEqual(ids(descendants(model.selected)), ['t4'])
  }
  assert.deepEqual(ids(get('life').roots), ['t3'])
  assert.deepEqual(ids(get('home','shell').roots), ['t1','t5'])
  assert.deepEqual(ids(get('meta', null, null).roots), ['t2'])
  assert.deepEqual(ids(get('meta', null, {...work, tabs: {}}).roots), ['t2'])
})

test('Markdown stays in both palettes without a toolbar shortcut or project sidebar toggle', () => {
  const source = name => readFileSync(new URL('../shared/mods/' + name, import.meta.url), 'utf8')
  assert.doesNotMatch(source('clay-tabs/main.js'), /tab-markdown/)
  assert.doesNotMatch(source('clay-status/main.js'), /clay-right|clay-board-toggle/)
  for (const mod of ['clay-tabs','local-markdown']) {
    const palette = JSON.parse(source(mod + '/mod.json')).palette
    assert.ok(palette.some(item => item.title === 'New Markdown tab' && item.command === 'tab.new'))
  }
})


test('pruning captures only current internal completions and preserves children, tasks and real terminals', () => {
  const agents = [{address:'t1', app:'codex'}]
  const item = {owner:'t1', id:'a', kind:'agent', name:'Private title', assignment:'Private task', status:'done', created_ms:15}
  const read = (extra=[],start=1) => overview(withActivity([terminal('t1',start),terminal('t3',19,'t1','done')],agents,
    [item,{...item,id:'b',created_ms:17,parent:'a',status:'working'}, {...item,id:'c',kind:'task',created_ms:18}, ...extra]),
    agents, [], [], {terminal:'t1'})
  const {completed} = pruneSnapshot(read(), [])
  assert.equal(completed.length,1)
  assert.doesNotMatch(JSON.stringify(completed), /Private/)
  const extra = [{...item,id:'later',created_ms:22}]
  const model = read(extra)
  const pruned = pruneSnapshot(model,completed)
  assert.equal(pruned.hidden,1)
  assert.equal(pruned.completed.length,2)
  assert.deepEqual(ids(model.selected.children), ['codex:t1:b','codex:t1:c','t3','codex:t1:later'])
  assert.equal(model.entries.get('codex:t1:b').parent,'t1')
  assert.equal(pruneSnapshot(read(extra,2),completed).hidden,0)
  const restored = read(extra)
  assert.equal(pruneSnapshot(restored,[]).hidden,0)
  assert.equal(restored.entries.get('codex:t1:b').parent,'codex:t1:a')
})

test('resumed subagents reappear and stay visible on a subsequent completion', () => {
  const agents = [{address:'t9',app:'codex'}]
  const read = status => overview(withActivity([],agents,[{id:'agent',owner:'t9',kind:'agent',status,created_ms:13}]),
    agents,[],[],{terminal:'t9'})
  const saved = pruneSnapshot(read('done'),null).completed
  assert.equal(saved.length,1)
  const running = read('working')
  const {retained} = pruneSnapshot(running,saved)
  assert.deepEqual(ids(running.selected.children), ['codex:t9:agent'])
  assert.deepEqual(retained,[])
  assert.equal(pruneSnapshot(read('done'),retained).hidden,0)
})
