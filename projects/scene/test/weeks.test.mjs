import assert from 'node:assert/strict'
import {test} from 'node:test'
import {weekBands,weekAt,scrollForWeek,calendarWeek,localToday,dateWindow} from '../../../packages/epic-timeline/src/weeks.ts'

const day = iso => Date.parse(iso+'T00:00:00Z')/86400000

test('ISO bands start Monday and clip both partial weeks around New Year',()=>{
  const weeks=weekBands(day('2026-12-27'),day('2027-01-05'))
  assert.deepEqual(weeks.map(w=>[w.label,w.year,w.end-w.start]),[
    ['W52',2026,1],['W53',2026,7],['W01',2027,1],
  ])
  assert.equal(weeks[1].start,day('2026-12-28'))
  assert.equal(weeks[2].start,day('2027-01-04'))
  assert.equal(weekBands(day('2024-12-30'),day('2025-01-01'))[0].year,2025)
})

test('bands use exact days at either zoom, independent of date column stride',()=>{
  assert.deepEqual(weekBands(NaN,NaN),[])
  for(const count of [1,7,16,85,370,12000]) {
    const weeks=weekBands(5,5+count)
    assert.ok(weeks.length<=84)
    assert.equal(weeks[0].start,5)
    assert.equal(weeks.at(-1).end,5+count)
    for(const [i,w] of weeks.entries()) if(i) {
      assert.equal(w.start,weeks[i-1].end)
      assert.equal(new Date(w.start*86400000).getUTCDay(),1)
    }
  }
})

test('navigation advances a single ISO week at both year boundaries and through grouped bands',()=>{
  const from=day('2026-12-27'), to=day('2027-01-05')
  const first=weekAt(from,from,to)
  const second=weekAt(first.end,from,to)
  const last=weekAt(second.end,from,to)
  assert.deepEqual([first.label,second.label,last.label],['W52','W53','W01'])
  assert.equal(weekAt(last.start-1,from,to).label,'W53')
  assert.equal(weekAt(first.start-1,from,to),null)
  assert.equal(weekAt(last.end,from,to),null)
  assert.equal(weekAt(NaN,NaN,NaN),null)
  assert.equal(weekAt(second.end,from,to+12000).end-second.end,7)
})

test('scroll offsets center the selected week and clamp to the visible edges',()=>{
  assert.equal(scrollForWeek(0,7,21,2100,700),0)
  assert.equal(scrollForWeek(7,14,21,2100,700),700)
  assert.equal(scrollForWeek(14,21,21,2100,700),1400)
  assert.equal(scrollForWeek(7,14,21,630,700),0)
})

test('calendar weeks continue past both data edges and across the ISO year',()=>{
  let current=calendarWeek(day('2027-01-01'))
  assert.equal(current.label,'W53')
  assert.equal(current.year,2026)
  current=calendarWeek(current.end)
  assert.equal(current.start,day('2027-01-04'))
  assert.equal(current.label,'W01')
  assert.equal(calendarWeek(current.start-1).year,2026)
  assert.equal(localToday(new Date(2027,0,4,0,10)),current.start)
  for(const year of ['0001','1800','2028','2700','9999']){
    const anchor=day(year+'-06-01')
    for(const stride of [1,5,500]){
      const page=dateWindow(anchor,stride,day('2026-12-15'))
      assert.equal(page.columns.length,168)
      assert.ok(page.start<=anchor&&anchor<page.end)
      assert.equal(page.columns[1]-page.start,stride)
      assert.ok(weekBands(page.start,page.end).length<=84)
    }
  }
})

test('empty plans start on a navigable calendar and recycled columns preserve phase alignment',()=>{
  const page=dateWindow(day('2027-01-01'),1,NaN)
  assert.equal(page.columns[84],day('2027-01-01'))
  const origin=day('2021-10-19')
  for(const delta of [-10001,4,800000]){
    const p=dateWindow(origin+delta,3,origin)
    assert.ok(p.columns.every(column=>(column-origin)%3===0))
    assert.equal(p.end-p.start,3*168)
  }
})
