import {execFile} from 'node:child_process'
import {createHash} from 'node:crypto'
import {closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {parseEnv} from 'node:util'
import {RequestError} from './local.mjs'

const preset='relay-six-v1'
// Review and update only when the fixed, public announcement script changes.
const scriptDigest='3fb08a5ff0bd9673d2e62a714b9e46a44843d8f490dc945343511f6e7513f2ff'
const defaultVoice='EXAVITQu4vr4xnSDxMaL'
const maxBytes=512*1024
const day=86_400_000
const inflight=new Map()

function privateFile(path,create=false){
  const fd=openSync(path,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK |
    (create?constants.O_CREAT:0),0o600)
  try {
    const file=fstatSync(fd)
    if(!file.isFile() || file.uid!==process.getuid() || file.mode&0o077 || file.nlink!==1)throw Error()
    if(create)return
    if(file.size>1024*1024)throw Error()
    return parseEnv(readFileSync(fd,'utf8')).ELEVENLABS_API_KEY
  } catch(error) {
    if(create)throw error
  } finally {closeSync(fd)}
}

function credential(root,scratchpad,env){
  if(env.ELEVENLABS_API_KEY!==undefined)return env.ELEVENLABS_API_KEY.trim()
  for(const directory of [root,scratchpad]){
    try {
      const key=privateFile(join(directory,'.env'))
      if(key)return key.trim()
    } catch { /* No readable owner-only file at this location. */ }
  }
}

// Only the isolated helper can contact the speech endpoint. Its stdin carries
// the credential. No inherited environment, provider errors or child logs.
function synthesize(root,request){
  return new Promise((resolve,reject)=>{
    const helper=join(root,'projects/scene/server/pa-voice.py')
    const child=execFile('/usr/bin/python3',['-I','-B',helper],
      {env:{},encoding:'buffer',timeout:18_000,maxBuffer:maxBytes},
      (error,data)=>error?reject(Error()):resolve(data))
    child.stdin.on('error',()=>{})
    child.stdin.end(JSON.stringify(request))
  })
}

function openCache(scratchpad){
  const folder=join(scratchpad,'voice-and-audio-outputs/private/clay-company-pa')
  mkdirSync(folder,{recursive:true,mode:0o700})
  const info=lstatSync(folder)
  if(!info.isDirectory() || info.uid!==process.getuid() || info.mode&0o077)throw Error()
  const file=join(folder,'speech.sqlite')
  privateFile(file,true)
  return new DatabaseSync(file)
}

function ensureSchema(db){
  db.exec(`CREATE TABLE IF NOT EXISTS clips(
    id TEXT PRIMARY KEY, attempted INTEGER NOT NULL, pending INTEGER NOT NULL, mp3 BLOB
  ) STRICT`)
}

// Reserve before making a billable call. A short lease covers termination,
// and even failed or ambiguous requests consume their rolling 24-hour slot.
async function load(root,cache,id,index,text,voiceId,cacheOnly,{env,send,now}){
  const db=openCache(cache)
  try {
    ensureSchema(db)
    const hit=db.prepare('SELECT mp3 FROM clips WHERE id=?').get(id)
    if(hit?.mp3)return Buffer.from(hit.mp3)
    if(cacheOnly)throw new RequestError(404,'This announcement has not been prepared yet.')
    const key=credential(root,cache,env)
    if(!key)throw new RequestError(503,'Set up the ElevenLabs API key to use this voice.')
    const time=now()
    const claim=db.prepare(`INSERT OR REPLACE INTO clips(id,attempted,pending)
      SELECT ?,?,1 WHERE NOT EXISTS(SELECT 1 FROM clips WHERE pending=1 AND attempted>?)
      AND NOT EXISTS(SELECT 1 FROM clips WHERE id=? AND (mp3 IS NOT NULL OR attempted>?))
      AND (SELECT count(*) FROM clips WHERE attempted>?)<10`)
      .run(id,time,time-30_000,id,time-day,time-day)
    if(!claim.changes)throw new RequestError(429,'Voice generation is busy or the daily limit was reached.')
    try {
      const audio=await send(root,{key,index,text,voiceId})
      if(!Buffer.isBuffer(audio) || audio.length<1024 || audio.length>maxBytes ||
        !(audio.toString('ascii',0,3)==='ID3' || (audio[0]===255 && (audio[1]&0xfe)===0xfa)))throw Error()
      db.prepare('UPDATE clips SET mp3=?,pending=0 WHERE id=?').run(audio,id)
      return audio
    } catch {
      db.prepare('UPDATE clips SET pending=0 WHERE id=?').run(id)
      throw new RequestError(502,'No usable speech returned. Try the Mac voice.')
    }
  } finally {db.close()}
}

export function createSpeechRenderer({env=process.env,home=homedir(),send=synthesize,now=Date.now}={}){
  const cache=join(home,'projects/scratchpad')
  return async function render(root,index,pa,{cacheOnly=false}={}){
    if(pa?.voice!=='elevenlabs')throw new RequestError(403,'Select the ElevenLabs voice first.')
    const voiceId=pa.voiceId==='' || pa.voiceId===undefined?defaultVoice:pa.voiceId
    if(typeof voiceId!=='string' || !/^[a-zA-Z0-9]{20}$/.test(voiceId))
      throw new RequestError(400,'Check your voice ID.')
    try {
      const lines=JSON.parse(readFileSync(join(root,'projects/scene/src/pa-lines.json'),'utf8'))
      if(createHash('sha256').update(JSON.stringify(lines)).digest('hex')!==scriptDigest)
        throw new RequestError(503,'Review the updated PA script before enabling speech.')
      const text=Array.isArray(lines) && Number.isSafeInteger(index) && lines[index]
      if(typeof text!=='string' || !text.trim() || text.length>180 || /[\x00-\x1f\[\]]/.test(text))
        throw new RequestError(400,'Unknown announcement.')
      const id=createHash('sha256').update(JSON.stringify([preset,voiceId,text])).digest('hex')
      const slot=join(cache,id)
      const existing=inflight.get(slot)
      if(existing)return await existing
      const pending=load(root,cache,id,index,text,voiceId,cacheOnly,{env,send,now})
      inflight.set(slot,pending)
      try {return await pending} finally {inflight.delete(slot)}
    } catch(error) {
      if(error instanceof RequestError)throw error
      throw new RequestError(503,'Company speech is unavailable.')
    }
  }
}

const renderer=createSpeechRenderer()
export async function renderSpeech(root,index,pa,options){
  return renderer(root,index,pa,options)
}
