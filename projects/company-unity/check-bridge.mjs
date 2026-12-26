import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const template = readFileSync('Assets/WebGLTemplates/Clay/index.html', 'utf8')
const script = template.split('<script>')[1].split('</script>')[0]
const timers = new Map()
const messages = []
const snapshots = []
const state = { workers: Array.from({ length: 51 }, (_, i) => ({
  id: String(i), project: i % 3, status: 'active', name: 'excluded'
})), selected: '3' }
const parent = { clayCompany: state, postMessage: (message, origin) => messages.push([message, origin]) }
const instance = {
  GetMetricsInfo: () => ({ movingAverageFps: 48.5, fps: 59 }),
  SendMessage: (target, name, json) => {
    assert.equal(target, 'Clay')
    assert.equal(name, 'LoadCompany')
    snapshots.push(JSON.parse(json))
  }
}
const view = { parent, document: { querySelector: () => ({ remove() {} }) },
  location: { origin: 'http://localhost' }, window: {},
  setInterval: (fn, delay) => timers.set(delay, fn), createUnityInstance: async () => instance }
await runInNewContext(script.replaceAll('{{{ PRODUCT_NAME }}}', 'Clay Company'), view)
assert.equal(snapshots[0].workers.length, 50)
assert.deepEqual(snapshots[0].workers[0], { id: '0', project: 0, status: 'active' })
timers.get(500)()
assert.equal(snapshots.length, 1)
state.selected = '6'
timers.get(500)()
assert.equal(snapshots[1].selected, '6')
timers.get(1000)()
assert.equal(messages[0][0].clayEngine, 'unity')
assert.equal(messages[0][0].fps, 48.5)
assert.equal(messages[0][1], view.location.origin)
console.log('Company C# compilation and simulated browser bridge passed')
