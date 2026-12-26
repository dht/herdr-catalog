import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Group, Mesh, BoxGeometry, MeshBasicMaterial, OrthographicCamera } from 'three'
import { bindCompanyDrops, createCompanyPicker, ticketMime } from '@scratchpad/company-three/interactions'

test('a ray resolves the nested worker and its deck, ignoring transparent halos', () => {
  const root = new Group(), district = new Group(), actor = new Group()
  const block = (w, z) => {
    const mesh = new Mesh(new BoxGeometry(w, w, 1), new MeshBasicMaterial())
    mesh.position.z = z
    return mesh
  }
  const halo = block(4, 3)
  halo.material.transparent = true
  district.userData.district = 0
  actor.userData.worker = 'w1'
  actor.add(block(1, 1))
  district.add(actor, block(3, 0), halo)
  root.add(district)
  root.updateMatrixWorld()
  const camera = new OrthographicCamera(-2, 2, 2, -2, 0.1, 20)
  camera.position.z = 10
  camera.updateMatrixWorld()
  const picker = createCompanyPicker(camera, root, {
    getBoundingClientRect: () => ({left: 50, top: 20, width: 400, height: 400}),
  })
  assert.deepEqual(picker({clientX: 250, clientY: 220}), {project: 0, worker: 'w1'})
  assert.deepEqual(picker({clientX: 350, clientY: 220}), {project: 0, worker: undefined})
  assert.equal(picker({clientX: 60, clientY: 30}), null)
  assert.equal(picker({clientX: -50, clientY: 30}), null)
})

function dragSurface(options) {
  const owner = new EventTarget()
  const container = Object.assign(new EventTarget(), {ownerDocument: {defaultView: owner}})
  const dispose = bindCompanyDrops(container, {
    pick: () => ({project: 0, worker: 'w1'}),
    workers: [{id: 'w1', project: 0}, {id: 'w2', project: 1}],
    onTarget: () => {},
    ...options,
  })
  function drag(data, type = 'drop') {
    const event = new Event(type, {cancelable: true})
    event.dataTransfer = {types: Object.keys(data), getData: key => data[key] ?? ''}
    container.dispatchEvent(event)
    return event.defaultPrevented
  }
  return {owner, dispose, drag}
}

test('ticket drops use the worker target even when a text fallback is present', () => {
  const tickets = [], moves = []
  const {drag} = dragSurface({
    onDropTicket: (...args) => tickets.push(args),
    onDropWorker: (...args) => moves.push(args),
  })
  const ticket = {[ticketMime]: 'issue-1', 'text/plain': 'w2'}
  assert.ok(drag(ticket, 'dragover'))
  assert.deepEqual(tickets, [])
  assert.ok(drag(ticket))
  assert.deepEqual(tickets, [['issue-1', 'w1']])
  assert.deepEqual(moves, [])
  drag({'text/plain': 'unknown'})
  drag({'text/plain': 'w2'})
  assert.deepEqual(moves, [['w2', 0]])
})

test('disabled, empty, stale and off-worker ticket drops cannot cause an action', () => {
  const payload = {[ticketMime]: 'issue-1', 'text/plain': 'w2'}
  const fail = () => assert.fail('unexpected callback')
  assert.equal(dragSurface({onDropWorker: fail}).drag(payload), false)
  dragSurface({onDropTicket: fail}).drag({[ticketMime]: ''})
  for (const hit of [null, {project: 0}, {project: 1, worker: 'w1'}, {project: 0, worker: 'gone'}]) {
    dragSurface({onDropTicket: fail, pick: () => hit}).drag(payload)
  }
})

test('drag cancellation and teardown clear hover and detach event handlers', () => {
  const targets = []
  const {drag, dispose, owner} = dragSurface({
    onDropWorker: () => assert.fail('handler still attached'),
    onTarget: target => targets.push(target),
  })
  const worker = {'text/plain': 'w1'}
  drag(worker, 'dragover')
  owner.dispatchEvent(new Event('dragend'))
  dispose()
  owner.dispatchEvent(new Event('dragend'))
  drag(worker)
  assert.deepEqual(targets, [{project: 0, worker: 'w1'}, null])
})
