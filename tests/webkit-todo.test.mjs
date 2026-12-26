import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {todoRows} from '../webkit/mods/local-todo/format.js'

const fixture='Next / Blocked:\r\n  ☐ Check the grid @needs(desktop)\r\n    Verify live.\r\n\r\nClay:\r\n  ✔ Test\n  ✘ Cancelled'
test('Todo+ headings, statuses, notes and tags are preserved across line endings',()=>{
  const rows=todoRows(fixture)
  assert.deepEqual(rows.map(r=>r.kind),['heading','open','note','heading','done','cancelled'])
  assert.ok(rows[1].blocked && !rows[4].blocked)
  assert.match(rows[1].text,/@needs\(desktop\)/)
})
test('Main TODO observes saved edits, skips unchanged frames and keeps the last copy during a failed read',async()=>{
  const code=readFileSync(new URL('../webkit/mods/local-todo/main.js',import.meta.url),'utf8')
    .replace(/^import .*$/gm,'').replace('export default class Todo','return class Todo')
  let changes=0, source=fixture, tick, work, reads=0
  const cls=Function('View','InputState','checking','readTextFile','todoRows',code)(
    class {},{new:()=>({on(){}})},()=>false,async()=>{reads++;return source},todoRows)
  const view=new cls()
  const cx={timer:{every:(ms,fn)=>{assert.ok(ms<=2000);tick=fn}},notify:()=>changes++,spawn:fn=>{work=fn(cx)}}
  view.init({},cx)
  tick(cx)
  await work
  assert.equal(reads,1)
  assert.equal(changes,1)
  tick(cx);await work
  assert.equal(changes,1)
  source=null
  tick(cx);await work
  assert.ok(view.unavailable)
  assert.equal(view.rows[1].kind,'open')
  source=fixture.replace('☐','✔')
  tick(cx);await work
  assert.ok(!view.unavailable)
  assert.equal(view.rows[1].kind,'done')
  await view.close()
  tick(cx)
  assert.equal(reads,4)
})
