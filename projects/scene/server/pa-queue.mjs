import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {closeSync, constants, fstatSync, openSync} from 'node:fs'
import {join} from 'node:path'
import {settingsDirectory,readSettings} from './settings.mjs'
import {RequestError,parse,respond} from './local.mjs'

function queue(root,now,operation){
  const file=join(settingsDirectory(root),'pa-queue.sqlite')
  const fd=openSync(file,constants.O_CREAT|constants.O_RDWR|constants.O_NOFOLLOW|constants.O_NONBLOCK,0o600)
  try {
    const stat=fstatSync(fd)
    if(!stat.isFile()||stat.uid!==process.getuid()||stat.nlink!==1||stat.mode&0o077)throw Error('Private file required.')
  } finally {closeSync(fd)}
  const db=new DatabaseSync(file,{allowExtension:false})
  try {
    db.exec(`PRAGMA busy_timeout=1500; PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS messages (
        number INTEGER PRIMARY KEY, text TEXT NOT NULL UNIQUE, created INTEGER NOT NULL,
        lease TEXT UNIQUE, expires INTEGER NOT NULL DEFAULT 0
      ) STRICT`)
    db.prepare('DELETE FROM messages WHERE created<? AND expires<=?').run(now-86400000,now)
    const result=operation(db)
    db.exec('COMMIT')
    return result
  } finally {db.close()}
}

export function enqueue(root,line,now=Date.now()){
  if(typeof line!=='string'||!/^[A-Za-z0-9 ,.'?!-]{1,180}$/.test(line)||
      !/[A-Za-z]/.test(line)||/[a-z0-9]{24}/i.test(line))throw Error('Use a short public English sentence.')
  const text=line.trim().replace(/ +/g,' ')
  return queue(root,now,db=>{
    const pending=db.prepare('SELECT count(*) AS n FROM messages').get().n
    if(db.prepare('SELECT 1 FROM messages WHERE text=?').get(text))return {queued:false,pending}
    if(pending>=32)throw Error('PA queue full.')
    db.prepare('INSERT INTO messages(text,created) VALUES(?,?)').run(text,now)
    return {queued:true,pending:pending+1}
  })
}

export function claim(root,now=Date.now()){
  return queue(root,now,db=>{
    const row=db.prepare('SELECT number,text,expires FROM messages ORDER BY number LIMIT 1').get()
    if(!row || row.expires>now)return null
    const id=randomUUID()
    db.prepare('UPDATE messages SET lease=?,expires=? WHERE number=?').run(id,now+90000,row.number)
    return {id,text:row.text}
  })
}

function lookup(root,id,ack,now){
  return queue(root,now,db=>{
    const message=db.prepare('SELECT text FROM messages WHERE lease=? AND expires>?').get(id,now)
    if(!message)throw new RequestError(409,'This announcement is no longer active.')
    if(ack)db.prepare('DELETE FROM messages WHERE lease=?').run(id)
    return message.text
  })
}

export async function queueRequest(root,req,res,stream,now){
  if(req.method!=='POST')throw new RequestError(405,'Use POST.')
  const body=await parse(req)
  const {action,id,voiceId,cacheOnly}=body
  const count=Object.keys(body).length
  if(action==='claim' && count===1)return respond(res,200,{message:claim(root,now())})
  if(typeof id==='string' && id.length===36){
    if(action==='ack' && count===2){
      lookup(root,id,true,now())
      return respond(res,200,{ok:true})
    }
    if(action==='stream' && count===4 && typeof cacheOnly==='boolean'){
      const text=lookup(root,id,false,now())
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
