import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { overview } from '../shared/mods/clay-agents/model.js'

// Exercise the tab strip's actual display function without a GPUI runtime.
const source = readFileSync(new URL('../shared/mods/clay-tabs/main.js', import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '').replace('export function tabStrip', 'function tabStrip')
  .replace('export default class Tabs', 'class Tabs')
const tabLabel = Function('View', source + '\nreturn label')(class {})
const program = { key: 'omp', name: 'Pi', agent: true }
function labels(title, name, extra = {}) {
  const tab = { id: 'a', named: Boolean(name), name }
  const lead = { terminal: 't1', tab: tab.id, program, title }
  const agent = { address: lead.terminal, program, title, tab: tab.id }
  const terminal = { address: lead.terminal, state: 'live', ...extra }
  const { selected } = overview([terminal], [agent], [lead], [tab], { terminal: lead.terminal })
  return { tree: selected.label, purpose: selected.purpose, summary: selected.summary, tab: tabLabel(tab, lead) }
}

test('Pi agent title decorations disappear across spinner frames, idle states, tree, summary and tabs', () => {
  const title = 'Slack: review the project handoff'
  for (const spinner of [...'⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏', '>', '']) {
    const live = 'π ' + spinner + ' \uf198 ' + title
    const expected = { tree: title, purpose: 'Slack: review the project', summary: title, tab: title }
    assert.deepEqual(labels(live), expected)
    assert.deepEqual(labels(live, 'Pi'), expected)
    assert.deepEqual(labels('⏳ ' + live), expected)
    assert.deepEqual(labels(live, live), expected)
  }
  assert.equal(labels('π ⠸ #project').tree, '#project')
  assert.equal(labels('π ⠸ #project').tab, '#project')
  assert.equal(labels('π ⠸ \uf198').tab, 'Pi')
  assert.equal(labels('π ⠸ \uf198 ~/folder').tab, 'Pi')
  assert.equal(labels('π ⠸ \uf198 ~/folder').tree, 'Pi')
  assert.equal(tabLabel({named: false}, {title: 'π ⠙ \uf198 Slack'}), 'Slack')
})

test('explicit labels, initials, mathematical symbols and punctuation remain meaningful', () => {
  for (const title of ['Pi planning', 'π estimates', 'Pi? What now?', 'π ≈ 3.14', 'Pi Day', 'π + θ', 'π > 3',
    'Pleasant π ⠸ example', 'π ⠁ Braille', 'Pi 🧪 experiments', 'Pi: Slack']) {
    const { tree, tab } = labels(title)
    assert.equal(tree, title)
    assert.equal(tab, title)
  }
  const live = 'π ⠙ \uf198 Slack: review a project'
  assert.equal(labels(live, 'Pi launch').tab, 'Pi launch')
  assert.equal(labels(live, 'Pi launch').tree, 'Pi launch')
  assert.equal(labels(live, 'Pi launch', {labels: {'clay.purpose':'My own Pi label'}}).tree, 'My own Pi label')
})
