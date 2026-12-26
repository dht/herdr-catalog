import assert from 'node:assert/strict'
import {chmodSync,existsSync,linkSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import test from 'node:test'
import {openCompanyStore} from '../server/company-store.mjs'
import {updateSettings} from '../server/settings.mjs'
import {migrateSites} from '../server/sites.mjs'
import {enqueue,claim} from '../server/pa-queue.mjs'
import {sqliteRequest} from '../server/sqlite-reader.mjs'
import {request} from './local-request.mjs'

const endpoint='/api/company/sqlite'
const sites='store=sites&table=sites'
const marker='Private fixture text'
function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'sqlite-reader-'))
  const folder=join(root,'private','company')
  const file=join(folder,'sites.sqlite')
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  function get(query='',{headers,inspect,...options}={}){
    const handle=(req,res)=>sqliteRequest(root,req,res,5173,inspect)
    return request(handle,{url:endpoint+(query?'?'+query:''),headers:{'x-clay-company':'1',...headers},...options})
  }
  function seed(){
    mkdirSync(folder,{recursive:true,mode:0o700})
    writeFileSync(file,'',{mode:0o600})
    const db=new DatabaseSync(file)
    try {
      migrateSites(db)
      db.exec("CREATE TABLE private_notes (id INTEGER PRIMARY KEY, value TEXT) STRICT")
      db.prepare('INSERT INTO private_notes VALUES(1,?)').run(marker)
      db.prepare('INSERT INTO site_context VALUES(1,?)').run(JSON.stringify({session:marker}))
      const insert=db.prepare('INSERT INTO sites VALUES(?,?,?,?,?)')
      for(let i=104;i>=0;i--)insert.run(i,'garden-'+i,'Garden '+i,'2026-02-01',marker)
      db.exec("INSERT INTO milestones VALUES('garden-1',1,'Frame the roof','active','garden-m1')")
      db.prepare('INSERT INTO site_tickets VALUES(?,?,?,?,?)').run('garden-t1','garden-m1',marker,'active',marker)
    } finally {db.close()}
  }
  return {root,folder,file,get,seed}
}

test('catalog does not create a missing database or bootstrap work',async t=>{
  const {root,get}=fixture(t)
  assert.deepEqual(await get(),{code:200,stores:[]})
  assert.equal((await get(sites)).code,503)
  assert.equal(existsSync(join(root,'private')),false)
})

test('only public columns, known tables and stable bounded pages are returned',async t=>{
  const {root,get,seed,file}=fixture(t)
  seed()
  updateSettings(root,{workspaces:{'internal/path':{providers:['omp']}}},0)
  const original=readFileSync(file)
  const catalog=await get()
  assert.deepEqual(catalog.stores.map(s=>[s.id,s.tables.map(table=>[table.name,table.count])]),[
    ['sites',[['sites',105],['milestones',1],['site_tickets',1]]],['settings',[['settings',1]]],
  ])
  const first=await get(sites)
  assert.equal(first.rows.length,50)
  assert.equal(first.total,105)
  assert.deepEqual(first.columns.map(c=>c.name),['slot','id','title','created'])
  assert.deepEqual(first.columns[0],{name:'slot',type:'INTEGER',primaryKey:true,notNull:true})
  assert.deepEqual((await get(sites+'&limit=2&offset=103')).rows,[
    [103,'garden-103','Garden 103','2026-02-01'],[104,'garden-104','Garden 104','2026-02-01']])
  assert.deepEqual((await get(sites+'&limit=100&offset=105')).rows,[])
  const milestones=await get('store=sites&table=milestones')
  assert.deepEqual(milestones.rows,[['garden-1',1,'Frame the roof','active','garden-m1']])
  assert.deepEqual(milestones.columns.filter(c=>c.primaryKey).map(c=>c.name),['site','ordinal'])
  const tickets=await get('store=sites&table=site_tickets')
  assert.deepEqual(tickets.rows,[['garden-t1','garden-m1','active']])
  const settings=await get('store=settings&table=settings')
  assert.deepEqual(settings.rows,[[1,1]])
  assert.doesNotMatch(JSON.stringify({catalog,first,milestones,tickets,settings}),/Private fixture|internal|private_notes|site_context|metadata|details|body/)
  assert.deepEqual(readFileSync(file),original)
})

test('reads through the exclusive roster owner when live and through a read-only file when closed',async t=>{
  const {folder,get}=fixture(t)
  const file=join(folder,'company.sqlite')
  const store=openCompanyStore(file)
  const frame=revision=>({revision,at:100+revision,label:marker,workers:[{session:marker}]})
  const job={worker:'w2',project:'garden',ticket:'garden-1',profile:{notes:marker},ref:marker}
  const query='store=company&table='
  try {
    store.append(frame(1),{kind:'start',command:{id:marker,digest:marker},job})
    const inspect=store.inspect
    assert.deepEqual((await get(query+'jobs',{inspect})).rows,[[1,1,'w2','garden','garden-1','working']])
    store.append(frame(2),{kind:'finish',job:{worker:'w2',start:1,status:'done',answer:marker}})
    const results=await get(query+'results',{inspect})
    assert.deepEqual(results.rows,[['w2',1]])
    assert.deepEqual((await get(query+'events',{inspect})).rows,[[1,101,'start'],[2,102,'finish']])
    assert.deepEqual((await get('',{inspect})).stores[0].tables.map(t=>t.count),[2,1,1])
    assert.throws(()=>inspect({table:'events',limit:999,offset:0}),{code:400})
    assert.throws(()=>inspect({table:'sqlite_master',limit:1,offset:0}),{code:404})
  } finally {store.close()}
  const original=readFileSync(file)
  assert.deepEqual((await get(query+'jobs')).rows,[[1,2,'w2','garden','garden-1','done']])
  assert.deepEqual(readFileSync(file),original)
})

test('rejects foreign origins, remote peers, missing browser provenance and write methods',async t=>{
  const {get}=fixture(t)
  for(const headers of [
    {'x-clay-company':undefined},{host:'foreign.test:5173'},{host:'localhost:9876'},
    {origin:'https://other.test'},{'sec-fetch-site':'cross-site'},{'sec-fetch-site':undefined},
  ])assert.equal((await get('',{headers})).code,403)
  assert.equal((await get('',{ip:'192.0.2.1'})).code,403)
  assert.equal((await get('',{method:'POST',body:{}})).code,405)
  assert.equal((await get('',{headers:{'sec-fetch-site':undefined,referer:'http://localhost:5173/'}})).code,200)
})

test('rejects arbitrary SQL, paths, unknown or duplicate parameters and invalid ranges',async t=>{
  const {get,seed}=fixture(t)
  seed()
  for(const suffix of ['sql=SELECT+1','columns=metadata','file=other','store=sites','table=sites',
    'offset=-1','offset=1000001','offset=1e2','limit=0','limit=101','limit=1.5','limit=1&limit=1'])
    assert.equal((await get(sites+'&'+suffix)).code,400,suffix)
  for(const query of ['store=pa&table=messages','store=sites&table=site_context','store=sites&table=private_notes',
    'store=../settings&table=settings','store=sites&table=__proto__','store=sites&table=sites%3BDROP+TABLE+sites'])
    assert.equal((await get(query)).code,404)
  assert.equal((await get(sites)).total,105)
})

test('omits unsafe title and ID values and refuses views disguised as public tables',async t=>{
  const {get,file,seed}=fixture(t)
  seed()
  const db=new DatabaseSync(file)
  try {
    const update=db.prepare('UPDATE sites SET title=? WHERE slot=?')
    for(const [i,title] of ['/private/location','token=fixture','A'.repeat(800),'user@example.test'].entries())update.run(title,i)
    db.exec("UPDATE sites SET id='session-fixture' WHERE slot=0")
    const rows=(await get(sites+'&limit=4')).rows
    assert.equal(rows[0][1],null)
    assert.ok(rows.every(row=>row[2]===null))
    db.exec('ALTER TABLE sites RENAME TO old_sites; CREATE VIEW sites AS SELECT * FROM old_sites')
    assert.equal((await get(sites)).code,404)
  } finally {db.close()}
})

test('rejects redirected or shared files and directories without leaking paths',async t=>{
  const {get,file,seed,folder,root}=fixture(t)
  seed()
  const original=join(root,'original')
  renameSync(file,original)
  symlinkSync(original,file)
  assert.deepEqual((await get()).stores,[])
  rmSync(file)
  linkSync(original,file)
  assert.equal((await get(sites)).code,404)
  rmSync(file)
  renameSync(original,file)
  chmodSync(file,0o644)
  assert.equal((await get(sites)).code,404)
  chmodSync(file,0o600)
  renameSync(folder,original)
  symlinkSync(original,folder)
  assert.deepEqual(await get(sites),{code:404,error:'Table unavailable.'})
})

test('WebKit exposes only PA lifecycle fields and never reads a message or lease into the viewer',async t=>{
  const {root,get}=fixture(t)
  const at=1900000000000
  enqueue(root,'Line one.',at)
  const {id}=claim(root,at+200)
  const route='store=pa&table=messages'
  assert.equal((await get(route)).code,404)
  const webkit=(q='')=>request((req,res)=>sqliteRequest(root,req,res,5186),{
    url:endpoint+(q?'?'+q:''),headers:{host:'127.0.0.1:5186','x-clay-company':'1'}})
  assert.equal((await webkit()).stores.find(s=>s.id==='pa').tables[0].count,1)
  const page=await webkit(route)
  assert.deepEqual(page.columns.map(c=>c.name),['number','status','created','claimed','played','dismissed','attempts'])
  assert.deepEqual(page.rows,[[1,'claimed',at,at+200,null,null,1]])
  assert.ok(!JSON.stringify(page).includes(id))
  assert.ok(!JSON.stringify(page).includes('Line one.'))
  assert.equal((await webkit(route+'&column=text')).code,400)
})
