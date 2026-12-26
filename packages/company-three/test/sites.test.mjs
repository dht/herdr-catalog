import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Color, OrthographicCamera, Vector3 } from 'three'
import { cityLayout, companySites, milestonePercent, projectLabel } from '@scratchpad/company-three/layout'
import { buildDistrictModel, buildProjectModel, milestoneColor, milestoneRoof } from '@scratchpad/company-three/geometry'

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

// Read the actual baked geometry, including the circular tower's discs.
function lightLevels(mesh, hex) {
  const {color, position} = mesh.attributes
  const expected = new Color(hex)
  const levels = new Set()
  for (let i=0; i<color.count; i++) {
    if (Math.abs(color.getX(i)-expected.r) < 1e-5 &&
        Math.abs(color.getY(i)-expected.g) < 1e-5 &&
        Math.abs(color.getZ(i)-expected.b) < 1e-5)
      levels.add(position.getY(i))
  }
  return [...levels].sort((a,b) => a-b)
}

test('every landmark and new site shows distinct effort levels in source order and a crane until done', () => {
  const statuses = ['blocked','active','done','open']
  const milestones = statuses.map(status => ({title:'Step',status}))
  assert.equal(new Set(statuses.map(milestoneColor)).size,4)
  for (const index of [0,1,2,3,4,5]) {
    // Keep the amber district's accent out of the active stripe measurement.
    const site = {...companySites[index%3], color:'#a1d7f0'}
    const parts = buildProjectModel(site,index,milestones)
    const levels = statuses.map(s => lightLevels(parts[1],milestoneColor(s)))
    let previous = 0
    for (const level of levels) {
      assert.ok(level[0] > previous)
      previous = level.at(-1)
    }
    assert.ok(lightLevels(parts[1],'#ffe08a').length > 0)
    const done = buildProjectModel(site,index,milestones.map(m => ({...m,status:'done'})))
    assert.equal(lightLevels(done[1],'#ffe08a').length,0)
    assert.equal(lightLevels(done[1],milestoneColor('blocked')).length,0)
    assert.ok(lightLevels(done[1],site.color).length > lightLevels(parts[1],site.color).length)
    for (const mesh of [...parts,...done]) mesh.dispose()
  }
})

test('one-effort sites stand tall, and playback with no effort data keeps the static landmarks', () => {
  for (const [index,site] of companySites.entries()) {
    const tasks = [{title:'Launch',status:'active'}]
    const construction = buildProjectModel(site,index,tasks)
    const historic = buildProjectModel(site,index)
    const empty = buildProjectModel(site,index,[])
    construction[0].computeBoundingBox()
    assert.ok(construction[0].boundingBox.max.y > 1.5)
    assert.ok(construction[0].boundingBox.max.y < milestoneRoof(tasks))
    assert.notDeepEqual(construction[0].attributes.position.array, historic[0].attributes.position.array)
    assert.deepEqual(empty[0].attributes.position.array, historic[0].attributes.position.array)
    assert.equal(lightLevels(historic[1],'#ffe08a').length,0)
    for (const mesh of [...construction,...historic,...empty]) mesh.dispose()
  }
})

test('meter and count use completed milestones only, including one-effort sites', () => {
  for (const [statuses, percent] of [
    [[], 0], [['active'], 0], [['done'], 100], [['blocked','done','active','open'], 25],
    [Array(14).fill('done'), 100],
  ]) {
    const progress = statuses.map(status => ({title:'Work', status}))
    assert.equal(milestonePercent(progress), percent)
    assert.equal(projectLabel('Site', progress).count, percent * statuses.length / 100 + '/' + statuses.length)
  }
})
