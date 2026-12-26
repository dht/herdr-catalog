import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync} from 'node:fs'
import {join} from 'node:path'
import config from '../company.json' with {type:'json'}
import {assertReferences} from '../../../scripts/clay-data.mjs'

export function migrateSites(db) {
  const version=db.prepare('PRAGMA user_version').get().user_version
  if(version>2)throw Error('Active Sites needs a newer catalog.')
  if(!version)db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS sites (
        slot INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, title TEXT NOT NULL, created TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS milestones (
        site TEXT REFERENCES sites(id) NOT NULL, ordinal INTEGER NOT NULL,
        title TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','active','blocked','done')),
        PRIMARY KEY(site,ordinal)
      ) STRICT;
      PRAGMA user_version=1;
      COMMIT;`)
  if(version<2){
    db.exec('BEGIN IMMEDIATE')
    try {
      if(db.prepare('PRAGMA user_version').get().user_version<2)db.exec(`
        ALTER TABLE sites ADD COLUMN metadata TEXT NOT NULL DEFAULT '{}';
        ALTER TABLE milestones ADD COLUMN effort TEXT;
        CREATE UNIQUE INDEX milestone_effort ON milestones(effort);
        CREATE TABLE site_tickets (
          id TEXT PRIMARY KEY, effort TEXT NOT NULL REFERENCES milestones(effort),
          title TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','active','blocked','done')),
          details TEXT NOT NULL
        ) STRICT;
        CREATE TABLE site_context (
          id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL CHECK(json_valid(data))
        ) STRICT;
        PRAGMA user_version=2;`)
      db.exec('COMMIT')
    } catch(error){db.exec('ROLLBACK');throw error}
  }
}

// Append-only positions extend the original three slots. A saved worker's project
// number has to identify the same epic after a restart or a board reorder.
function withSites(root, operation, write=false) {
  const dir=join(root,'private','company'), path=join(dir,'sites.sqlite')
  mkdirSync(dir,{recursive:true,mode:0o700})
  if(!existsSync(path)) {
    try { closeSync(openSync(path,'wx',0o600)) } catch(e) { if(e.code!=='EEXIST')throw e }
  }
  const file=lstatSync(path)
  if(!file.isFile()||file.nlink!==1||file.uid!==process.getuid()||file.mode&0o077)throw Error('Invalid site database')
  const db=new DatabaseSync(path,{enableForeignKeyConstraints:true,allowExtension:false})
  try {
    db.exec(`PRAGMA busy_timeout=1500;
      PRAGMA trusted_schema=OFF;`)
    migrateSites(db)
    const initial=!db.prepare('SELECT 1 FROM site_context').get()
    db.exec(write||initial?'BEGIN IMMEDIATE':'BEGIN')
    if(initial&&!db.prepare('SELECT 1 FROM site_context').get())importBoard(root,db)
    const result=operation(db)
    db.exec('COMMIT')
    return result
  } finally { db.close() }
}

const fields=(rows,keys)=>(rows??[]).map(row=>Object.fromEntries(
  keys.split(' ').filter(key=>Object.hasOwn(row,key)).map(key=>[key,row[key]])))

function statusOf(work){
  if(work.length && work.every(t=>t.status==='done'))return 'done'
  if(work.some(t=>t.status==='blocked'))return 'blocked'
  return work.some(t=>t.status!=='open'||t.completedPhases>0)?'active':'open'
}

function addTicket(db,{id,effort,title,status,...details}){
  db.prepare('INSERT INTO site_tickets VALUES(?,?,?,?,?)').run(id,effort,title,status,JSON.stringify(details))
}

function addMilestone(db,site,ordinal,title,status){
  const effort=site+'-m'+ordinal
  db.prepare('UPDATE milestones SET effort=? WHERE site=? AND ordinal=?').run(effort,site,ordinal)
  addTicket(db,{id:site+'-t'+ordinal,effort,title,status,doneWhen:title,
    next:status==='done'?'Completed':title,phases:[title]})
}

function recordCreated(history,at,id,count){
  let event=history.find(e=>e.at===at)
  if(!event)history.push(event={at,added:[]})
  event.added.push(id)
  for(let i=1;i<=count;i++)event.added.push(id+'-m'+i,id+'-t'+i)
  history.sort((a,b)=>a.at.localeCompare(b.at))
}

// Import only once. This preserves v1 project numbers, original ticket IDs and
// recorded dates, including v1 sites created before the base board was migrated.
function importBoard(root,db){
  const data=JSON.parse(readFileSync(join(root,'herdr/data/state.json'),'utf8'))
  assertReferences(data)
  const context={sample:data.sample,
    sessions:fields(data.sessions,'id title ticket status'),
    attention:fields(data.attention,'id title target status kind due'),
    history:fields(data.history,'at added')}
  for(const site of db.prepare('SELECT * FROM sites ORDER BY slot').all()){
    const rows=db.prepare('SELECT * FROM milestones WHERE site=? ORDER BY ordinal').all(site.id)
    for(const m of rows)addMilestone(db,site.id,m.ordinal,m.title,m.status)
    recordCreated(context.history,site.created,site.id,rows.length)
  }
  const occupied=new Set(db.prepare('SELECT slot FROM sites').all().map(s=>s.slot))
  let extra=config.projects.length
  for(const {id,title,...metadata} of fields(data.goals,'id title emoji codename kind')){
    let slot=config.projects.indexOf(id)
    if(slot<0){
      while(occupied.has(extra))extra++
      slot=extra++
    }
    const at=data.history.find(e=>e.added.includes(id))?.at??''
    db.prepare('INSERT INTO sites VALUES(?,?,?,?,?)').run(slot,id,title,at,JSON.stringify(metadata))
    const milestones=data.efforts.filter(e=>e.goal===id)
    for(const [i,m] of milestones.entries()){
      const status=statusOf(data.tickets.filter(t=>t.effort===m.id))
      db.prepare('INSERT INTO milestones VALUES(?,?,?,?,?)').run(id,i+1,m.title,status,m.id)
    }
  }
  for(const ticket of fields(data.tickets,'id title effort status doneWhen next phases completedPhases'))addTicket(db,ticket)
  db.prepare('INSERT INTO site_context VALUES(1,?)').run(JSON.stringify(context))
  snapshot(db)
}

function snapshot(db,webkit=false) {
  const context=JSON.parse(db.prepare('SELECT data FROM site_context').get().data)
  const sites=db.prepare('SELECT * FROM sites ORDER BY slot').all()
  const ids=sites.map(s=>s.id)
  if(sites.some((s,i)=>s.slot!==i)||config.projects.some((id,i)=>ids[i]!==id))
    throw Error('Site order changed. Check the project configuration.')
  const board={...context,
    goals:sites.map(({id,title,metadata})=>{
      const attributes=JSON.parse(metadata)
      // Imported aliases mask later SQLite title edits in both the city and Gantt.
      if(webkit)delete attributes.codename
      return {...attributes,id,title}
    }),
    efforts:db.prepare(webkit
      ? `SELECT m.effort AS id,m.title,m.site AS goal,m.ordinal,m.status FROM milestones m
         JOIN sites s ON s.id=m.site ORDER BY s.slot,m.ordinal`
      : 'SELECT effort AS id,title,site AS goal FROM milestones ORDER BY rowid').all(),
    tickets:db.prepare('SELECT * FROM site_tickets ORDER BY rowid').all().map(({details,...t})=>({...JSON.parse(details),...t}))}
  assertReferences(board)
  const projects=ids.map(id=>{
    const goal=board.goals.find(g=>g.id===id)
    if(!goal)throw Error('Missing Clay project')
    return goal.codename || goal.title
  })
  const tickets=board.tickets.map(({id,title,doneWhen,effort,status})=>({
    id,title,doneWhen,status,project:ids.indexOf(board.efforts.find(e=>e.id===effort)?.goal)
  })).filter(t=>t.project>=0)
  if(webkit){
    const levels=new Map(ids.map(id=>[id,[]]))
    for(const {goal,title,status} of board.efforts)levels.get(goal).push({title,status})
    const progress=ids.map(id=>levels.get(id))
    // Read connections are short-lived. SQLite data_version only compares reads
    // on one connection, so identify the displayed snapshot by its content.
    const boardRevision=createHash('sha256').update(JSON.stringify(board)).digest('hex').slice(0,16)
    return {board,ids,projects,tickets,progress,boardRevision}
  }
  const levels=db.prepare('SELECT title,status FROM milestones WHERE site=? ORDER BY ordinal')
  const progress=ids.map(id=>levels.all(id))
  return {board,ids,projects,tickets,progress}
}

export function readSites(root,{webkit=false}={}) {
  return withSites(root,db=>snapshot(db,webkit))
}

function label(value) {
  if(typeof value!=='string'||!value.trim()||value.length>100||/[\x00-\x1f]/.test(value))
    throw Error('Use a short single-line title.')
  return value.trim()
}

export function createSite(root,id,title,milestones=[],now=new Date()){
  if(typeof id!=='string'||!/^[a-z][a-z0-9-]{0,47}$/.test(id))throw Error('Use a lowercase slug of up to 48 characters.')
  if(!Array.isArray(milestones)||milestones.length>12)throw Error('Specify up to twelve milestones.')
  const names=(milestones.length?milestones:['Define scope']).map(label)
  const day=[now.getFullYear(),now.getMonth()+1,now.getDate()].map(n=>String(n).padStart(2,'0')).join('-')
  return withSites(root,db=>{
    const {ids,board}=snapshot(db)
    if(board.goals.some(g=>g.id===id))throw Error('This epic already exists.')
    db.prepare('INSERT INTO sites(slot,id,title,created) VALUES(?,?,?,?)').run(ids.length,id,label(title),day)
    const add=db.prepare("INSERT INTO milestones(site,ordinal,title,status) VALUES(?,?,?,'open')")
    names.forEach((name,i)=>{
      add.run(id,i+1,name)
      addMilestone(db,id,i+1,name,'open')
    })
    const context=JSON.parse(db.prepare('SELECT data FROM site_context').get().data)
    recordCreated(context.history,day,id,names.length)
    db.prepare('UPDATE site_context SET data=?').run(JSON.stringify(context))
    snapshot(db) // Roll back on a collision with any existing Clay ID.
    return {id,title:label(title),milestones:names}
  },true)
}

export function updateMilestone(root,id,ordinal,status){
  if(!Number.isSafeInteger(ordinal)||ordinal<1||!['open','active','blocked','done'].includes(status))
    throw Error('Expected a milestone number and open, active, blocked or done.')
  return withSites(root,db=>{
    const m=db.prepare('SELECT effort FROM milestones WHERE site=? AND ordinal=?').get(id,ordinal)
    if(!m)throw Error('No such SQLite milestone.')
    const rows=db.prepare('SELECT id FROM site_tickets WHERE effort=?').all(m.effort)
    if(rows.length!==1)throw Error('Update the individual tickets for this milestone.')
    setStatus(db,rows[0].id,status)
    return {id,ordinal,status}
  },true)
}

function setStatus(db,id,status){
  const ticket=db.prepare('SELECT t.effort,t.details,m.site,m.ordinal FROM site_tickets t JOIN milestones m USING(effort) WHERE t.id=?').get(id)
  if(!ticket)throw Error('No such SQLite ticket.')
  const details=JSON.parse(ticket.details)
  if(status!=='done' && details.completedPhases===details.phases?.length)delete details.completedPhases
  if(id===ticket.site+'-t'+ticket.ordinal && ticket.effort===ticket.site+'-m'+ticket.ordinal && details.phases?.length===1)
    details.next=status==='done'?'Completed':details.phases[0]
  db.prepare('UPDATE site_tickets SET status=?,details=? WHERE id=?').run(status,JSON.stringify(details),id)
  const work=db.prepare("SELECT status,json_extract(details,'$.completedPhases') AS completedPhases FROM site_tickets WHERE effort=?").all(ticket.effort)
  db.prepare('UPDATE milestones SET status=? WHERE effort=?').run(statusOf(work),ticket.effort)
  return {id,status}
}

export function updateSiteTicket(root,id,status){
  if(!['open','active','blocked','done'].includes(status))throw Error('Invalid ticket status.')
  return withSites(root,db=>setStatus(db,id,status),true)
}
