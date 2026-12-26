import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OrthographicCamera, Vector3 } from 'three'
import { cityLayout, companySites, projectLabel } from '@scratchpad/company-three/layout'
import { buildDistrictModel, milestoneRoof } from '@scratchpad/company-three/geometry'

test('the original triangle and caller-supplied site positions retain their routing', () => {
  assert.equal(cityLayout(3).sites, companySites)
  assert.deepEqual(cityLayout(3).bridges, [[0, 1], [1, 2], [2, 0]])
  const custom = companySites.slice(1)
  assert.equal(cityLayout(4, custom).sites, custom)
  assert.deepEqual(cityLayout(4, custom).bridges, [[0, 1]])
  assert.deepEqual(cityLayout(1, []).bridges, [])
})

test('grids frame every sign and deck with bridges only between direct neighbors', () => {
  for (const n of [4, 5, 7, 10, 20, 50, 100]) {
    const {sites, bridges, width, height, radius} = cityLayout(n)
    const camera = new OrthographicCamera(-width/2, width/2, height/2, -height/2, .1, radius*2+2)
    camera.position.set(0, 14, 20).setLength(radius+1)
    camera.position.y += .64
    camera.lookAt(0,.64,0)
    camera.updateMatrixWorld()
    assert.equal(sites.length, n)
    assert.equal(new Set(sites.map(s => [s.x,s.z].join())).size, n)
    const reached = new Set([0])
    for (const [a,b] of bridges) {
      assert.ok(reached.has(a))
      reached.add(b)
      const {x,z} = sites[a], end = sites[b]
      assert.ok(x === end.x || z === end.z)
      assert.ok(Math.hypot(x-end.x,z-end.z) > 5.5)
      for (const site of sites) {
        const inside = (site.x-x)*(site.x-end.x) < 0 && site.z === z ||
                       (site.z-z)*(site.z-end.z) < 0 && site.x === x
        assert.equal(inside, false)
      }
    }
    assert.equal(reached.size,n)
    for (const {x,z} of sites) {
      for (const [dx,y,dz] of [[0,milestoneRoof(Array(12)),-.9],[-2.75,0,0],[2.75,0,0],[0,-.76,2.75]]) {
        const p = new Vector3(x+dx,y,z+dz).project(camera)
        assert.ok(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) < 1)
      }
    }
  }
})

test('project labels count only done efforts and retain every title and status', () => {
  assert.deepEqual(projectLabel('Old'), {count:'',tooltip:'Old'})
  assert.equal(projectLabel('New',[]).count, '0/0')
  const stages = ['open','active','blocked','done'].map((status,i) => ({title:'Milestone '+i,status}))
  const label = projectLabel('Site', stages)
  assert.equal(label.count, '1/4')
  assert.deepEqual(label.tooltip.split('\n'), ['Site · 1/4','Milestone 0 · open','Milestone 1 · active','Milestone 2 · blocked','Milestone 3 · done'])
})

test('floors grow to twelve, use distinct status lighting and gain windows on completion', () => {
  const build = (n, status) => {
    const tasks = Array.from({length:n}, () => ({title:'Build', status}))
    const [shell, lights] = buildDistrictModel(companySites[0],tasks)
    shell.computeBoundingBox()
    const height = shell.boundingBox.max.y
    assert.ok(height < milestoneRoof(tasks))
    const rgb = lights.attributes.color.array
    shell.dispose()
    lights.dispose()
    return {height,rgb}
  }
  const open = build(1,'open'), active = build(1,'active'), blocked = build(1,'blocked'), done = build(1,'done')
  assert.notDeepEqual(open.rgb, active.rgb)
  assert.notDeepEqual(active.rgb, blocked.rgb)
  assert.ok(done.rgb.length > open.rgb.length)
  assert.ok(build(2,'done').height > open.height)
  assert.deepEqual(build(12,'blocked'), build(13,'blocked'))
})
