import { test } from 'node:test'
import assert from 'node:assert/strict'
import { framing, layout } from '../src/OrbitWorld.ts'

test('four Orbit projects stay selectable while settling on narrow and wide screens', () => {
  for(const [width,height] of [[390,550],[768,448],[860,450],[1440,660]]) {
    const {compact,zoom} = framing(4,width,height)
    const world = layout(4,compact)
    assert.equal(world.bodies.length,4)
    do {
      const projected = world.bodies.map(({p,radius}) => ({
        x:width/2+p.x*zoom, y:height/2-p.y*zoom, r:radius*zoom,
      }))
      for(const [i,a] of projected.entries()) {
        const clearance = Math.max(a.r, width<700 ? 62 : 92)
        assert.ok(a.x>=clearance && a.x<=width-clearance)
        assert.ok(a.y>=a.r && a.y+a.r+56<=height)
        for(const b of projected.slice(i+1)) {
          assert.ok(Math.hypot(a.x-b.x,a.y-b.y)>a.r+b.r)
          assert.ok(Math.abs(a.x-b.x)>2*clearance || Math.abs(a.y-b.y)>a.r+b.r+56)
        }
      }
    } while(world.advance())
  }
})
