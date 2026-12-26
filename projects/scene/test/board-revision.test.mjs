import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync,mkdtempSync,rmSync,copyFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createCompany} from '../server/company.mjs'
import {request} from './local-request.mjs'

function fixture(t,port=5186){
  const root=mkdtempSync(join(tmpdir(),'clay-board-revision-'))
  mkdirSync(join(root,'herdr/data'),{recursive:true})
  copyFileSync(new URL('../../../herdr/data/state.example.json',import.meta.url),join(root,'herdr/data/state.json'))
  const company=createCompany({root,port})
  t.after(()=>{company.close();rmSync(root,{recursive:true,force:true})})
  const host='127.0.0.1:'+port
  const get=(url='/api/company',options={})=>request(company.handle,{
    ...options,url,headers:{host,origin:'http://'+host,'x-clay-company':'1',...options.headers}
  })
  return {get,file:join(root,'private/company/sites.sqlite')}
}

test('WebKit city and overview follow external SQL edits without advancing the roster',async t=>{
  const {get,file}=fixture(t)
  const initial=await get()
  assert.equal(initial.code,200)
  const {revision,token}=initial
  assert.match(initial.boardRevision,/^[0-9a-f]{16}$/)
  const incremental=()=>get('/api/company',{headers:{'x-clay-after':String(revision),'x-clay-token':token}})
  const overview=()=>get('/api/company/overview')
  assert.equal((await incremental()).boardRevision,initial.boardRevision)
  assert.equal((await overview()).boardRevision,initial.boardRevision)
  const db=new DatabaseSync(file)
  try {
    db.exec("UPDATE sites SET title='New site name' WHERE slot=0")
    const renamed=await incremental()
    assert.equal(renamed.projects[0],'New site name')
    assert.notEqual(renamed.boardRevision,initial.boardRevision)
    const view=await overview()
    assert.equal(view.boardRevision,renamed.boardRevision)
    assert.equal(view.board.goals[0].title,'New site name')
    assert.equal(view.board.goals[0].codename,undefined)
    const effort=view.board.efforts[0]
    const status=effort.status==='blocked'?'active':'blocked'
    db.prepare('UPDATE milestones SET status=? WHERE effort=?').run(status,effort.id)
    const changed=await incremental()
    assert.equal(changed.progress[0][effort.ordinal-1].status,status)
    assert.notEqual(changed.boardRevision,renamed.boardRevision)
    assert.equal((await overview()).board.efforts[0].status,status)
    const ticket=changed.tickets[0]
    db.prepare("UPDATE site_tickets SET title='Revised ticket', status='done' WHERE id=?").run(ticket.id)
    const edited=await incremental()
    assert.equal(edited.tickets[0].title,'Revised ticket')
    assert.equal(edited.tickets[0].status,'done')
    assert.notEqual(edited.boardRevision,changed.boardRevision)
    assert.equal(edited.revision,revision)
    assert.deepEqual(edited.history,[])
    assert.equal((await overview()).boardRevision,edited.boardRevision)
    const roster=await get('/api/company',{body:{action:'size',size:20,revision},token})
    assert.equal(roster.revision,revision+1)
    assert.equal(roster.boardRevision,edited.boardRevision)
  } finally {db.close()}
})

test('stock Company keeps its imported aliases and API shape',async t=>{
  const {get}=fixture(t,5173)
  const city=await get()
  const view=await get('/api/company/overview')
  assert.equal(city.projects[0],view.board.goals[0].codename)
  assert.equal('boardRevision' in city,false)
  assert.equal('boardRevision' in view,false)
})
