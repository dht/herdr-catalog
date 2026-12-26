import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Color } from 'three'
import { buildWorkSite, buildProjectModel, milestoneColor } from '@scratchpad/company-three/geometry'
import { companySites } from '@scratchpad/company-three/layout'

const site = companySites[0]
const statuses = ['done','active','blocked','open']
const steps = n => Array.from({length:n}, (_,i) => ({title:String(i), status:statuses[i%4]}))

test('the workbench retains the original deck and leaves room in front for robots', () => {
  const original = buildProjectModel(site,0)
  for (const n of [0,1,6,12,20]) {
    const parts = buildWorkSite(site, steps(n))
    parts.forEach((mesh,i) => {
      const {position} = mesh.attributes
      let top = 0
      for (let v=0; v<position.count; v++) {
        const y = position.getY(v)
        if (y > .02) {
          assert.ok(position.getZ(v)<0)
          top = Math.max(top, y)
        }
      }
      mesh.computeBoundingBox()
      original[i].computeBoundingBox()
      for (const axis of ['x','z']) {
        assert.equal(mesh.boundingBox.min[axis],original[i].boundingBox.min[axis])
        assert.equal(mesh.boundingBox.max[axis],original[i].boundingBox.max[axis])
      }
      assert.ok(top>0 && top<=1.35)
      mesh.dispose()
    })
  }
  original.forEach(mesh => mesh.dispose())
})

test('one distinct, status-colored block per milestone in source order, up to twelve', () => {
  for (let n=0; n<=13; n++) {
    const progress = steps(n)
    const [shell,lights] = buildWorkSite(site,progress)
    const {position,color} = lights.attributes
    const blocks = []
    for (let i=0; i<position.count; i++) {
      if (position.getY(i)<=.02) continue
      const hex = '#'+new Color().fromBufferAttribute(color,i).getHexString()
      if (hex!==site.color) blocks.push({x:position.getX(i),hex})
    }
    blocks.sort((a,b)=>a.x-b.x)
    const edges = [...new Map(blocks.map(point=>[point.x,point.hex])).values()]
    assert.deepEqual(edges,progress.slice(0,12).flatMap(({status})=>[milestoneColor(status),milestoneColor(status)]))
    shell.dispose()
    lights.dispose()
  }
})
