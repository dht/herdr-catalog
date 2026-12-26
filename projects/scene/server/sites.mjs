import {DatabaseSync} from 'node:sqlite'
import {closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync} from 'node:fs'
import {join} from 'node:path'
import config from '../company.json' with {type:'json'}
import {assertReferences} from '../../../scripts/clay-data.mjs'

export function migrateSites(db) {
  const version=db.prepare('PRAGMA user_version').get().user_version
  if(version>1)throw Error('Active Sites needs a newer catalog.')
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
    db.exec(write?'BEGIN IMMEDIATE':'BEGIN')
    const result=operation(db)
    db.exec('COMMIT')
    return result
  } finally { db.close() }
}

const fields=(rows,keys)=>(rows??[]).map(row=>Object.fromEntries(
  keys.split(' ').filter(key=>Object.hasOwn(row,key)).map(key=>[key,row[key]])))

function snapshot(root,db) {
  const data=JSON.parse(readFileSync(join(root,'herdr/data/state.json'),'utf8'))
  const board={
    sample:data.sample,goals:fields(data.goals,'id title emoji codename kind'),
    efforts:fields(data.efforts,'id title goal'),
    tickets:fields(data.tickets,'id title effort status doneWhen next phases completedPhases'),
    sessions:fields(data.sessions,'id title ticket status'),
    attention:fields(data.attention,'id title target status kind'),
    history:fields(data.history,'at added'),
  }
  const ids=[...config.projects]
  const milestones=db.prepare('SELECT * FROM milestones WHERE site=? ORDER BY ordinal')
  for(const site of db.prepare('SELECT * FROM sites ORDER BY slot').all()) {
    if(site.slot!==ids.length)throw Error('Site order changed. Check the project configuration.')
    ids.push(site.id)
    board.goals.push({id:site.id,title:site.title,kind:'finite',emoji:'🏗️'})
    let event=board.history.find(e=>e.at===site.created)
    if(!event)board.history.push(event={at:site.created,added:[]})
    event.added.push(site.id)
    for(const m of milestones.all(site.id)){
      const effort=site.id+'-m'+m.ordinal, ticket=site.id+'-t'+m.ordinal
      board.efforts.push({id:effort,title:m.title,goal:site.id})
      board.tickets.push({id:ticket,title:m.title,effort,status:m.status,doneWhen:m.title,
        next:m.status==='done'?'Completed':m.title,phases:[m.title]})
      event.added.push(effort,ticket)
    }
  }
  board.history.sort((a,b)=>a.at.localeCompare(b.at))
  assertReferences(board)
  const projects=ids.map(id=>{
    const goal=board.goals.find(g=>g.id===id)
    if(!goal)throw Error('Missing Clay project')
    return goal.codename || goal.title
  })
  const tickets=board.tickets.map(({id,title,doneWhen,effort,status})=>({
    id,title,doneWhen,status,project:ids.indexOf(board.efforts.find(e=>e.id===effort)?.goal)
  })).filter(t=>t.project>=0)
  const progress=ids.map(goal=>board.efforts.filter(e=>e.goal===goal).map(e=>{
    const work=board.tickets.filter(t=>t.effort===e.id)
    const complete=work.length>0 && work.every(t=>t.status==='done')
    const blocked=work.some(t=>t.status==='blocked')
    const started=work.some(t=>t.status!=='open'||t.completedPhases>0)
    return {title:e.title,status:complete?'done':blocked?'blocked':started?'active':'open'}
  }))
  return {board,ids,projects,tickets,progress}
}

export function readSites(root) {
  return withSites(root,db=>snapshot(root,db))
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
    const {ids,board}=snapshot(root,db)
    if(board.goals.some(g=>g.id===id))throw Error('This epic already exists.')
    db.prepare('INSERT INTO sites VALUES(?,?,?,?)').run(ids.length,id,label(title),day)
    const add=db.prepare("INSERT INTO milestones VALUES(?,?,?,'open')")
    names.forEach((name,i)=>add.run(id,i+1,name))
    snapshot(root,db) // Roll back on a collision with any existing Clay ID.
    return {id,title:label(title),milestones:names}
  },true)
}

export function updateMilestone(root,id,ordinal,status){
  if(!Number.isSafeInteger(ordinal)||ordinal<1||!['open','active','blocked','done'].includes(status))
    throw Error('Expected a milestone number and open, active, blocked or done.')
  return withSites(root,db=>{
    const {changes}=db.prepare('UPDATE milestones SET status=? WHERE site=? AND ordinal=?').run(status,id,ordinal)
    if(!changes)throw Error('No such SQLite milestone.')
    return {id,ordinal,status}
  },true)
}
