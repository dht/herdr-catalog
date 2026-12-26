import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {closeSync, constants, fstatSync, openSync} from 'node:fs'
import {join} from 'node:path'
import {settingsDirectory,readSettings} from './settings.mjs'
import {RequestError,parse,respond} from './local.mjs'

const day=86_400_000, leaseMs=90_000
const pending="status IN ('queued','claimed')"

// Run inside the same write transaction as the first operation. The old
// table made text unique forever, which would prevent repeating a played line.
function migrate(db){
  const version=db.prepare('PRAGMA user_version').get().user_version
  if(version===1)return
  if(version!==0)throw Error('PA queue requires a newer catalog.')
  const columns=db.prepare('PRAGMA table_info(messages)').all().map(row=>row.name)
  if(columns.length){
    if(columns.join(',')!=='number,text,created,lease,expires')throw Error('Unknown PA queue schema.')
    db.exec('ALTER TABLE messages RENAME TO old_messages')
  }
  db.exec(`CREATE TABLE messages (
    number INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL, created INTEGER NOT NULL,
    lease TEXT UNIQUE, expires INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','claimed','played','dismissed')),
    claimed INTEGER, played INTEGER, dismissed INTEGER,
    attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts>=0),
    CHECK((status='claimed')=(lease IS NOT NULL)),
    CHECK((status='claimed')=(expires>0)),
    CHECK((status='played')=(played IS NOT NULL)),
    CHECK((status='dismissed')=(dismissed IS NOT NULL))
  ) STRICT;
  CREATE UNIQUE INDEX pending_text ON messages(text) WHERE ${pending}`)
  if(columns.length){
    // The previous format used a fixed 90-second lease and no attempt counter.
    db.prepare(`INSERT INTO messages(number,text,created,lease,expires,status,claimed,attempts)
      SELECT number,text,created,lease,expires,
        CASE WHEN lease IS NULL THEN 'queued' ELSE 'claimed' END,
        CASE WHEN lease IS NOT NULL THEN expires-? END, lease IS NOT NULL
      FROM old_messages`).run(leaseMs)
    db.exec('DROP TABLE old_messages')
  }
  db.exec('PRAGMA user_version=1')
}

function queue(root,now,operation){
  const file=join(settingsDirectory(root),'pa-queue.sqlite')
  const fd=openSync(file,constants.O_CREAT|constants.O_RDWR|constants.O_NOFOLLOW|constants.O_NONBLOCK,0o600)
  try {
    const stat=fstatSync(fd)
    if(!stat.isFile()||stat.uid!==process.getuid()||stat.nlink!==1||stat.mode&0o077)throw Error('Private file required.')
  } finally {closeSync(fd)}
  const db=new DatabaseSync(file,{allowExtension:false})
  try {
    db.exec('PRAGMA busy_timeout=1500; PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE')
    migrate(db)
    db.prepare(`UPDATE messages SET status='queued',lease=NULL,expires=0
      WHERE status='claimed' AND expires<=?`).run(now)
    db.prepare(`DELETE FROM messages WHERE (status='queued' AND created<?)
      OR coalesce(played,dismissed)<?`).run(now-day,now-day)
    const result=operation(db)
    db.exec(`DELETE FROM messages WHERE number IN (
      SELECT number FROM messages WHERE status IN ('played','dismissed')
      ORDER BY coalesce(played,dismissed) DESC, number DESC LIMIT -1 OFFSET 128
    )`)
    db.exec('COMMIT')
    return result
  } finally {db.close()}
}

export function enqueue(root,line,now=Date.now()){
  if(typeof line!=='string'||!/^[A-Za-z0-9 ,.'?!-]{1,180}$/.test(line)||
      !/[A-Za-z]/.test(line)||/[a-z0-9]{24}/i.test(line))throw Error('Use a short public English sentence.')
  const text=line.trim().replace(/ +/g,' ')
  return queue(root,now,db=>{
    const count=db.prepare(`SELECT count(*) AS n FROM messages WHERE ${pending}`).get().n
    if(db.prepare(`SELECT 1 FROM messages WHERE text=? AND ${pending}`).get(text))return {queued:false,pending:count}
    if(count>=32)throw Error('PA queue full.')
    db.prepare('INSERT INTO messages(text,created) VALUES(?,?)').run(text,now)
    return {queued:true,pending:count+1}
  })
}

export function claim(root,now=Date.now()){
  return queue(root,now,db=>{
    const row=db.prepare(`SELECT number,text,expires FROM messages WHERE ${pending} ORDER BY number LIMIT 1`).get()
    if(!row || row.expires>now)return null
    const id=randomUUID()
    db.prepare(`UPDATE messages SET lease=?,expires=?,claimed=?,status='claimed',attempts=attempts+1
      WHERE number=?`).run(id,now+leaseMs,now,row.number)
    return {id,text:row.text}
  })
}

function lookup(root,id,action,now){
  const message=queue(root,now,db=>{
    if(action==='stream')return db.prepare('SELECT text FROM messages WHERE lease=?').get(id)
    const status=action==='played'?'played':action==='dismiss'?'dismissed':'queued'
    return db.prepare(`UPDATE messages SET status=?,lease=NULL,expires=0,played=?,dismissed=?
      WHERE lease=? RETURNING number`).get(status,status==='played'?now:null,status==='dismissed'?now:null,id)
  })
  if(!message)throw new RequestError(409,'This announcement is no longer active.')
  return message.text
}

export async function queueRequest(root,req,res,stream,now){
  if(req.method!=='POST')throw new RequestError(405,'Use POST.')
  const body=await parse(req)
  const {action,id,voiceId,cacheOnly}=body
  const count=Object.keys(body).length
  if(action==='claim' && count===1)return respond(res,200,{message:claim(root,now())})
  if(typeof id==='string' && id.length===36){
    if(['played','dismiss','release'].includes(action) && count===2){
      lookup(root,id,action,now())
      return respond(res,200,{ok:true})
    }
    if(action==='stream' && count===4 && typeof cacheOnly==='boolean'){
      const text=lookup(root,id,action,now())
      const {pa}=readSettings(root)
      if(pa.voice!=='elevenlabs'||voiceId!==pa.voiceId)throw new RequestError(409,'Voice selection changed.')
      let started=false
      try {
        await stream(root,text,pa,{cacheOnly,onChunk(bytes){
          if(res.destroyed)return
          if(!started){
            res.writeHead(200,{'Content-Type':'audio/mpeg','Cache-Control':'private, no-store',
              'Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff'})
            started=true
          }
          res.write(bytes)
        }})
        if(res.destroyed)return
        if(!started)throw new RequestError(503,'Empty announcement.')
        return res.end()
      } catch(error){
        if(started)return res.destroy()
        throw error
      }
    }
  }
  throw new RequestError(400,'Invalid PA request.')
}
