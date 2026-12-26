import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync,mkdtempSync,rmSync,copyFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {EventEmitter} from 'node:events'
import {companyPlugin} from '../server/company.mjs'
import {readSites,updateMilestone,updateSiteTicket} from '../server/sites.mjs'
import {request} from './local-request.mjs'

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'clay-sites-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  mkdirSync(join(root,'herdr/data'),{recursive:true})
  const seed=join(root,'herdr/data/state.json')
  copyFileSync(new URL('../../../herdr/data/state.example.json',import.meta.url),seed)
  return {root,seed}
}

test('v1 slots survive the one-time board import and ticket edits update a shared floor',t=>{
  const {root,seed}=fixture(t)
  mkdirSync(join(root,'private/company'),{recursive:true})
  const file=join(root,'private/company/sites.sqlite')
  writeFileSync(file,'',{mode:0o600})
  const db=new DatabaseSync(file)
  try {
    db.exec(`CREATE TABLE sites(slot INTEGER PRIMARY KEY,id TEXT UNIQUE NOT NULL,title TEXT NOT NULL,created TEXT NOT NULL) STRICT;
      CREATE TABLE milestones(site TEXT REFERENCES sites(id) NOT NULL,ordinal INTEGER NOT NULL,title TEXT NOT NULL,status TEXT NOT NULL,PRIMARY KEY(site,ordinal)) STRICT;
      INSERT INTO sites VALUES(3,'tower','Tower','2026-01-01');
      INSERT INTO milestones VALUES('tower',1,'Roof','active');
      PRAGMA user_version=1;`)
  } finally {db.close()}
  const {board,ids}=readSites(root)
  assert.equal(ids[3],'tower')
  assert.ok(board.tickets.some(t=>t.id==='tower-t1'&&t.status==='active'))
  rmSync(seed)
  assert.deepEqual(readSites(root).board,board)
  const effort=board.efforts.find(e=>board.tickets.filter(t=>t.effort===e.id).length>1)
  const ordinal=board.efforts.filter(e=>e.goal===effort.goal).findIndex(e=>e.id===effort.id)+1
  assert.throws(()=>updateMilestone(root,effort.goal,ordinal,'done'),/individual tickets/)
  const work=board.tickets.filter(t=>t.effort===effort.id)
  const floor=()=>readSites(root).progress[ids.indexOf(effort.goal)][ordinal-1].status
  for(const {id} of work)updateSiteTicket(root,id,'done')
  assert.equal(floor(),'done')
  updateSiteTicket(root,work[0].id,'blocked')
  assert.equal(floor(),'blocked')
})

test('reader before and after Command Center startup sees current data without starting workers',async t=>{
  const {root,seed}=fixture(t)
  const server=companyPlugin(root),httpServer=new EventEmitter()
  let handle
  server.configureServer({config:{server:{host:'127.0.0.1',port:5186}},httpServer,middlewares:{use:fn=>{handle=fn}}})
  t.after(server.closeBundle)
  const get=url=>request(handle,{url,headers:{host:'127.0.0.1:5186','x-clay-company':'1'}})
  const url='/api/company/sqlite'
  assert.deepEqual(await get(url),{code:200,stores:[]})
  const {tickets}=await get('/api/company')
  rmSync(seed)
  assert.deepEqual((await get(url)).stores.map(s=>s.id),['sites','company','settings'])
  const ticket=tickets[0]
  const next=ticket.status==='done'?'active':'done'
  updateSiteTicket(root,ticket.id,next)
  const rows=await get(url+'?store=sites&table=site_tickets')
  assert.equal(rows.rows.find(row=>row[0]===ticket.id)[2],next)
  assert.equal((await get('/api/company/overview')).board.tickets.find(t=>t.id===ticket.id).status,next)
  assert.equal((await get('/api/company')).tickets.find(t=>t.id===ticket.id).status,next)
  assert.equal((await get(url+'?store=company&table=jobs')).total,0)
  httpServer.emit('close')
  assert.equal((await get(url)).code,503)
})
