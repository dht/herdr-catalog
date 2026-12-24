import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OrthographicCamera, Vector3 } from 'three'
import { readFile } from 'node:fs/promises'
import { briefing, cityZoom, command, eye, lots, siteMarker, target } from '../src/coordination.ts'

const data=JSON.parse(await readFile(new URL('../../../herdr/data/state.json',import.meta.url),'utf8'))
const sites=data.efforts.map(e=>({
  ...e, position:lots[e.id],
  floors:data.tickets.filter(ticket=>ticket.effort===e.id),
  radius:1.55,
})).filter(site=>site.position)

test('the ground pad stays clear of sites and visible below them at common viewport sizes',()=>{
  for(const site of sites){
    const [x,z]=site.position
    assert.ok(Math.hypot(x-command[0],z-command[2])>site.radius+1.3)
  }
  for(const [width,height] of [[320,317],[390,326],[465,305],[768,485],[1000,635],[1400,750]]){
    const camera=new OrthographicCamera(-width/2,width/2,height/2,-height/2,.1,100)
    camera.position.set(...eye)
    camera.lookAt(...target)
    camera.updateMatrixWorld()
    camera.zoom=cityZoom(width,height,sites)
    camera.updateProjectionMatrix()
    const p=new Vector3(...command).project(camera)
    assert.ok(p.x>0 && p.y<0)
    assert.ok((1+p.y)*height/2>1.08*camera.zoom+13)
    for(const site of sites){
      const [x,z]=site.position
      const marker=new Vector3(...siteMarker(site,true)).add(new Vector3(x,0,z)).project(camera)
      const dx=Math.abs(marker.x-p.x)*width/2, dy=Math.abs(marker.y-p.y)*height/2
      assert.ok(dy>.76*camera.zoom+15 || dx>.95*camera.zoom+42,site.id)
      assert.ok((1-Math.abs(marker.y))*height/2>14,site.id)
    }
    const taller=sites.map(site=>({...site,floors:[...site.floors,...Array(12)]}))
    assert.ok(cityZoom(width,height,taller)<=camera.zoom)
  }
})

test('orchestrator reflects reassignments and prioritizes blocked floors over active and open work',()=>{
  const floors=['done','open','active','blocked'].map(status=>({id:status,phases:[{status}]}))
  const members=[{id:'lead'},{id:'reviewer'}]
  const site={id:'a',floors}
  const summary=briefing(site,members,{lead:'a',reviewer:'a'})
  assert.equal(summary.focus.id,'blocked')
  assert.equal(summary.blocked.length,1)
  assert.deepEqual(summary.team,members)
  assert.equal(summary.progress,1)
  assert.equal(summary.total,4)
  const next=briefing({...site,floors:floors.slice(0,3)},members,{lead:'b',reviewer:null})
  assert.equal(next.team.length,0)
  assert.equal(next.focus.id,'active')
  assert.equal(briefing({...site,floors:[]},members,{}).status,'open')
})
