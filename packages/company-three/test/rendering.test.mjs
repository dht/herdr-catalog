import { test } from 'node:test'
import assert from 'node:assert/strict'
import { companySites, workerRoles, workerColor, workerSlot } from '@scratchpad/company-three/layout'
import { buildDistrictModel, buildWorkerModel, createGeometryBatch } from '@scratchpad/company-three/geometry'

test('single through 50-person teams fit on a deck with unique slots', () => {
  for (let n = 1; n <= 50; n++) {
    const slots = new Set()
    for (let i = 0; i < n; i++) {
      const {x, z, size} = workerSlot(i, n)
      assert.ok(size > 0 && Math.hypot(x, z) + size * 0.45 < 2.51)
      slots.add([x, z].join(','))
    }
    assert.equal(slots.size, n)
  }
  assert.throws(() => workerSlot(0, 0), RangeError)
  assert.throws(() => workerSlot(-1, 1), RangeError)
})

test('working bots use project colors and outcome rings survive a project change', () => {
  const color = '#bc9bff'
  assert.equal(workerColor('working', color), color)
  assert.equal(workerColor('failed', color), workerColor('interrupted', color))
  assert.equal(workerColor('done', color), workerColor('done', '#ffbe61'))
  assert.notEqual(workerColor('stopping', color), workerColor('done', color))
})

test('districts and all worker variants bake to two valid colored geometries', () => {
  const models = [...companySites.map(buildDistrictModel),
    ...workerRoles.map(role => buildWorkerModel(role, companySites[0].color))]
  for (const pair of models) {
    assert.equal(pair.length, 2)
    for (const mesh of pair) {
      mesh.computeBoundingSphere()
      assert.ok(mesh.boundingSphere.radius > 0)
      assert.equal(mesh.attributes.position.count, mesh.attributes.color.count)
      assert.equal(mesh.attributes.position.count, mesh.attributes.normal.count)
      assert.equal(mesh.attributes.position.count % 3, 0)
      mesh.dispose()
    }
  }
})

test('geometry batch positions, sizes and colors are retained after merging', () => {
  const parts = createGeometryBatch()
  assert.throws(() => parts.finish())
  parts.box('#ff0000', 2, 0, 0, 2, 2, 2)
  parts.box('#00ff00', -2, 0, 0, 2, 2, 2)
  const mesh = parts.finish()
  mesh.computeBoundingBox()
  assert.deepEqual(mesh.boundingBox.min.toArray(), [-3, -1, -1])
  assert.deepEqual(mesh.boundingBox.max.toArray(), [3, 1, 1])
  assert.equal(mesh.attributes.color.getX(0), 1)
  assert.equal(mesh.attributes.color.getY(mesh.attributes.color.count - 1), 1)
  mesh.dispose()
})
