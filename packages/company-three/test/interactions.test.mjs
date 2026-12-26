import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Group, Mesh, BoxGeometry, MeshBasicMaterial, OrthographicCamera } from 'three'
import { bindCompanyDrops, bindRobotDrag, createCompanyPicker, ticketMime } from '@scratchpad/company-three/interactions'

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

function librarySurface({pick, enabled = true}) {
  const targets = [], drops = []
  const owner = Object.assign(new EventTarget(), {innerWidth: 800, innerHeight: 500})
  const deck = {closest: () => null}
  const sign = {closest: () => ({dataset: {clayProject: '0'}})}
  let visible = deck
  const container = Object.assign(new EventTarget(), {
    ownerDocument: {defaultView: owner, elementFromPoint: () => visible},
    contains: el => el === deck || el === sign,
  })
  const dispose = bindCompanyDrops(container, {
    pick, workers: [], onTarget: t => targets.push(t),
    onDropTemplate: enabled ? (...args) => drops.push(args) : undefined,
  })
  function send(phase, options = {}, element = deck) {
    visible = element
    const detail = {phase, template: 'pr-reviewer', x: .25, y: .75, ...options}
    owner.dispatchEvent(new CustomEvent('clay-library-drag', {detail}))
  }
  return {send, sign, dispose, targets, drops}
}

test('native library drag maps web coordinates, highlights the whole district and repicks on release', () => {
  const points = []
  const {send, sign, dispose, targets, drops} = librarySurface({
    pick: point => { points.push(point); return {project: 2, worker: 'w2'} },
  })
  send('move')
  assert.deepEqual(targets, [{project: 2}])
  assert.deepEqual(drops, [])
  send('drop', {}, sign)
  send('drop', {x: .75, y: .5})
  assert.deepEqual(points, [{clientX: 200, clientY: 375}, {clientX: 600, clientY: 250}])
  assert.deepEqual(drops, [['pr-reviewer', 0], ['pr-reviewer', 2]])
  assert.equal(targets.at(-1), null)
  dispose()
  send('drop')
  assert.equal(drops.length, 2)
})

test('library drag leaves on cancel, miss, overlay, or invalid input and respects disabled controls', () => {
  const pick = ({clientX}) => clientX === 0 ? null : {project: 1}
  const {send, targets, drops} = librarySurface({pick})
  send('move')
  send('cancel')
  send('move', {x: 0})
  send('drop', {x: 0})
  send('drop', {}, {})
  send('drop', {x: NaN})
  send('drop', {y: -1})
  send('drop', {template: 'unknown id'})
  send('bogus')
  assert.deepEqual(targets, [{project: 1}, ...Array(8).fill(null)])
  assert.deepEqual(drops, [])
  const disabled = librarySurface({pick, enabled: false})
  disabled.send('move')
  disabled.send('drop')
  assert.deepEqual(disabled.targets, [])
  assert.deepEqual(disabled.drops, [])
})

function robotSurface() {
  const owner = new EventTarget(), canvas = new EventTarget()
  const targets = [], drops = [], selections = []
  let captured, badge
  const sign = {closest: () => ({dataset: {clayProject:'2'}})}
  const overlay = {closest: () => null}
  Object.assign(canvas, {
    style:{cursor:'default'}, closest: () => null,
    setPointerCapture: id => { captured = id }, hasPointerCapture: id => id === captured,
    releasePointerCapture: () => { captured = undefined },
    parentElement: {contains: el => el === canvas || el === sign},
    ownerDocument: {
      defaultView:owner,
      elementFromPoint: x => x === 75 ? sign : x > 90 ? overlay : canvas,
      createElement: () => ({style:{},remove(){ badge = undefined }}),
      body:{appendChild: el => { badge = el }},
    },
  })
  const dispose = bindRobotDrag(canvas, {
    workers:[{id:'w1',name:'Robot',project:0}],
    pick: ({clientX:x}) => x < 15 ? {project:0,worker:'w1'} : x < 35 ? {project:0} : {project:1},
    onTarget: hit => targets.push(hit), onWorker: id => selections.push(id),
    onRobotDrop: (...args) => drops.push(args),
  })
  let orbits = 0
  canvas.addEventListener('pointerdown', () => orbits++)
  function send(type, x, pointerId=1) {
    canvas.dispatchEvent(Object.assign(new Event(type), {pointerId, isPrimary:true, clientX:x, clientY:0, button:0}))
  }
  return {send, owner, targets, drops, selections, dispose, orbits:()=>orbits, badge:()=>badge, captured:()=>captured}
}

test('bot tap selects once, ordinary deck presses still orbit, and drag repicks sign or deck on release', () => {
  const r = robotSurface()
  r.send('pointerdown', 20)
  r.send('pointerup', 20)
  r.send('pointerdown', 10)
  r.send('pointerup', 13)
  r.send('click', 13)
  assert.deepEqual(r.selections, ['w1'])
  assert.equal(r.orbits(), 1)
  r.send('pointerdown', 10)
  r.send('pointermove', 60)
  assert.equal(r.captured(), 1)
  assert.equal(r.badge().textContent, 'Robot')
  assert.deepEqual(r.targets.at(-1), {project:1})
  r.send('pointerup', 75, 2)
  assert.deepEqual(r.drops, [])
  r.send('pointerup', 75)
  assert.deepEqual(r.drops, [['w1',2]])
  assert.equal(r.badge(), undefined)
  assert.equal(r.captured(), undefined)
  assert.equal(r.targets.at(-1), null)
  r.send('pointerdown', 10)
  r.send('pointermove', 75)
  r.send('pointerup', 60)
  assert.deepEqual(r.drops, [['w1',2],['w1',1]])
  r.dispose()
})

test('a bot drag never drops onto its own site, overlay or after cancellation and teardown', () => {
  for (const cause of ['own','overlay','pointercancel','lostpointercapture','blur','Escape','dispose']) {
    const r = robotSurface()
    r.send('pointerdown', 10)
    r.send('pointermove', 60)
    if (cause === 'Escape') r.owner.dispatchEvent(Object.assign(new Event('keydown'), {key:'Escape'}))
    else if (cause === 'blur') r.owner.dispatchEvent(new Event('blur'))
    else if (cause === 'dispose') r.dispose()
    else if (cause.includes('pointer')) r.send(cause, 60)
    r.send('pointerup', cause === 'own' ? 25 : cause === 'overlay' ? 99 : 60)
    assert.equal(r.badge(), undefined)
    assert.equal(r.captured(), undefined)
    assert.deepEqual(r.drops, [], cause)
    assert.deepEqual(r.selections, [], cause)
    r.dispose()
  }
})
