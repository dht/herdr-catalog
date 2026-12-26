import {DatabaseSync} from 'node:sqlite'
import {closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync} from 'node:fs'
import {dirname} from 'node:path'
import {inspectCompany} from './sqlite-reader.mjs'

// Append migrations only. Version N means the first N entries have committed.
const migrations = [`
CREATE TABLE events (
  revision INTEGER PRIMARY KEY CHECK (revision > 0),
  at_ms INTEGER NOT NULL,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  workers_json TEXT NOT NULL CHECK (json_type(workers_json) = 'array'),
  command_id TEXT UNIQUE,
  command_digest TEXT,
  CHECK ((command_id IS NULL) = (command_digest IS NULL))
) STRICT;
CREATE TABLE jobs (
  start_revision INTEGER PRIMARY KEY REFERENCES events(revision),
  last_revision INTEGER NOT NULL REFERENCES events(revision),
  worker TEXT NOT NULL,
  project TEXT NOT NULL,
  ticket TEXT NOT NULL,
  git_range TEXT,
  profile_json TEXT NOT NULL CHECK (json_type(profile_json) = 'object'),
  status TEXT NOT NULL CHECK (status IN ('working','stopping','cancelled','failed','done','interrupted')),
  CHECK (last_revision >= start_revision)
) STRICT;
CREATE UNIQUE INDEX active_worker ON jobs(worker) WHERE status IN ('working','stopping');
CREATE TABLE results (
  worker TEXT PRIMARY KEY,
  start_revision INTEGER NOT NULL UNIQUE REFERENCES jobs(start_revision),
  answer TEXT NOT NULL CHECK (length(answer) <= 6000)
) STRICT;
`, `CREATE INDEX events_by_time ON events(at_ms);`]

export function migrate(db) {
  const version=db.prepare('PRAGMA user_version').get().user_version
  if(version>migrations.length) throw Error('Company database requires a newer catalog.')
  for(let i=version;i<migrations.length;i++) {
    db.exec(migrations[i])
    db.exec('PRAGMA user_version = '+(i+1))
  }
}

function transaction(db,fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const value=fn()
    db.exec('COMMIT')
    return value
  } catch(error) {
    if(db.isTransaction!==false) db.exec('ROLLBACK')
    throw error
  }
}

function importTimeline(db,path) {
  if(!path || !existsSync(path) || db.prepare('SELECT 1 FROM events LIMIT 1').get()) return
  const frames=JSON.parse(readFileSync(path,'utf8'))
  if(!Array.isArray(frames)) throw Error('Invalid Company history.')
  const insert=db.prepare("INSERT INTO events(revision,at_ms,kind,label,workers_json) VALUES(?,?,'import',?,?)")
  let last=0
  for(const {revision,at,label,workers} of frames) {
    if(!Number.isSafeInteger(revision) || revision<=last || !Number.isSafeInteger(at) ||
       typeof label!=='string' || !Array.isArray(workers) || ![10,20,50].includes(workers.length) ||
       workers.some((w,i)=>w?.id!=='w'+i || ![0,1,2].includes(w.project) ||
          !['name','role','team','status'].every(k=>typeof w[k]==='string')))
      throw Error('Invalid Company history frame.')
    insert.run(revision,at,label,JSON.stringify(workers))
    last=revision
  }
}

export function openCompanyStore(path,legacy) {
  if(path!==':memory:') {
    mkdirSync(dirname(path),{recursive:true,mode:0o700})
    if(!existsSync(path)) closeSync(openSync(path,'wx',0o600))
    if(!lstatSync(path).isFile()) throw Error('Company database must be a regular file.')
  }
  const db=new DatabaseSync(path,{enableForeignKeyConstraints:true,allowExtension:false})
  try {
    // A second Vite process must never mistake live CLI children for abandoned jobs.
    db.exec('PRAGMA locking_mode=EXCLUSIVE; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL')
    transaction(db,()=>{
      migrate(db)
      importTimeline(db,legacy)
    })
    const latest=db.prepare('SELECT revision,workers_json FROM events ORDER BY revision DESC LIMIT 1').get()
    const current=latest && {revision:latest.revision,workers:JSON.parse(latest.workers_json)}
    // Keep a baseline even after a long quiet interval. Read only the requested
    // revisions so a busy day does not require caching every roster in memory.
    const baseline=db.prepare(`SELECT coalesce(
      (SELECT revision FROM events WHERE at_ms < ? ORDER BY at_ms DESC, revision DESC LIMIT 1),
      (SELECT min(revision) FROM events)) AS first`)
    const frames=db.prepare(`SELECT revision,at_ms AS at,label,workers_json FROM events
      WHERE revision >= ? ORDER BY revision`)
    function timeline(cutoff,after) {
      const {first}=baseline.get(cutoff)
      const history=frames.all(Math.max(first,after+1)).map(({workers_json,...frame})=>
        ({...frame,workers:JSON.parse(workers_json)}))
      return {first,history}
    }
    const results=new Map(db.prepare('SELECT worker,answer FROM results').all().map(r=>[r.worker,r.answer]))
    const previous=db.prepare('SELECT command_digest FROM events WHERE command_id=?')
    const insert=db.prepare('INSERT INTO events(revision,at_ms,kind,label,workers_json,command_id,command_digest) VALUES(?,?,?,?,?,?,?)')
    const clear=db.prepare('DELETE FROM results WHERE worker=?')
    function append(frame,{kind,command,job,reset,forget=[]}) {
      transaction(db,()=>{
        const {revision,at,label,workers}=frame
        insert.run(revision,at,kind,label,JSON.stringify(workers),command?.id??null,command?.digest??null)
        if(reset) db.exec('DELETE FROM results')
        for(const id of forget) clear.run(id)
        if(kind==='recover') {
          db.prepare("UPDATE jobs SET status='interrupted',last_revision=? WHERE status IN ('working','stopping')").run(revision)
        } else if(kind==='start') {
          db.prepare(`INSERT INTO jobs(start_revision,last_revision,worker,project,ticket,git_range,profile_json,status)
            VALUES(?,?,?,?,?,?,?,'working')`).run(revision,revision,job.worker,job.project,job.ticket,job.ref??null,JSON.stringify(job.profile))
        } else if(job) {
          const update=db.prepare(`UPDATE jobs SET status=?,last_revision=? WHERE start_revision=? AND worker=?
            AND status IN ('working','stopping')`).run(job.status,revision,job.start,job.worker)
          if(update.changes!==1) throw Error('Company job no longer active.')
          if(job.answer) db.prepare('INSERT INTO results(worker,start_revision,answer) VALUES(?,?,?)')
            .run(job.worker,job.start,job.answer)
        }
      })
    }
    return {current,timeline,results,append,inspect:query=>inspectCompany(db,query),
      previous:id=>previous.get(id)?.command_digest,close:()=>db.close()}
  } catch(error) {
    db.close()
    throw error
  }
}
