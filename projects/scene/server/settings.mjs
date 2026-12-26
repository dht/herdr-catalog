import {DatabaseSync} from 'node:sqlite'
import {closeSync,constants,fstatSync,lstatSync,mkdirSync,openSync} from 'node:fs'
import {join} from 'node:path'

const defaults = {
  pa:{voice:'mac', voiceId:'EXAVITQu4vr4xnSDxMaL', volume:.65, minSeconds:120, maxSeconds:300},
  providers:['codex','omp'],
  workspaces:{},
}

function invalid(message='Invalid Clay settings.') {
  throw Object.assign(Error(message), {code:'SETTINGS_INVALID'})
}

function object(value, fields) {
  if (!value || typeof value!=='object' || Object.getPrototypeOf(value)!==Object.prototype ||
      (fields && Object.keys(value).some(k=>!fields.includes(k)))) invalid('Unexpected settings field.')
}

function providers(value) {
  if (!Array.isArray(value) || !value.length || value.length>3 || new Set(value).size!==value.length ||
      !Array.from(value).every(id=>['codex','claude','omp'].includes(id))) invalid('Choose one or more distinct providers.')
  return [...value]
}

function validate(value) {
  object(value,Object.keys(defaults))
  const {pa,workspaces}=value
  object(pa,Object.keys(defaults.pa))
  if (!['mac','elevenlabs'].includes(pa.voice) || typeof pa.voiceId!=='string' ||
      !/^[a-zA-Z0-9]{20}$/.test(pa.voiceId)) invalid('Check the speech provider and voice ID.')
  if (!Number.isFinite(pa.volume) || pa.volume<0 || pa.volume>1) invalid('Volume must be between 0 and 1.')
  if (![pa.minSeconds,pa.maxSeconds].every(n=>Number.isSafeInteger(n) && n>=1 && n<=86400) ||
      pa.minSeconds>pa.maxSeconds) invalid('Use ordered announcement intervals of 1–86400 whole seconds.')
  object(workspaces)
  if (Object.keys(workspaces).length>256) invalid('Too many workspace overrides.')
  const overrides={}
  for (const [id,config] of Object.entries(workspaces)) {
    workspaceId(id)
    object(config,['providers'])
    overrides[id]={providers:providers(config.providers)}
  }
  return {pa:{...pa},providers:providers(value.providers),workspaces:overrides}
}

function workspaceId(id) {
  if (!/^[A-Za-z0-9_.:/-]{1,128}$/.test(id) || Object.hasOwn(Object.prototype,id) || id==='prototype')
    invalid('Invalid workspace ID.')
}

function merge(current,patch) {
  object(patch,Object.keys(defaults))
  if (!Object.keys(patch).length) invalid('Provide a settings patch.')
  if (Object.hasOwn(patch,'pa')) object(patch.pa,Object.keys(defaults.pa))
  if (Object.hasOwn(patch,'workspaces')) object(patch.workspaces)
  const workspaces={...current.workspaces}
  for (const [id,config] of Object.entries(patch.workspaces??{})) {
    workspaceId(id)
    if (config===null) delete workspaces[id]
    else workspaces[id]=config
  }
  return validate({...current,...patch,pa:{...current.pa,...patch.pa},workspaces})
}

export function settingsDirectory(root) {
  const folder=join(root,'private')
  mkdirSync(folder,{recursive:true,mode:0o700})
  const dir=lstatSync(folder)
  if (!dir.isDirectory() || dir.uid!==process.getuid() || dir.mode&0o022)
    throw Error('Check ownership and permissions of private/.')
  return folder
}

function connect(root) {
  const path=join(settingsDirectory(root),'clay-settings.sqlite')
  const fd=openSync(path,constants.O_CREAT|constants.O_RDWR|constants.O_NOFOLLOW|constants.O_NONBLOCK,0o600)
  try {
    const file=fstatSync(fd)
    if (!file.isFile() || file.nlink!==1 || file.uid!==process.getuid() || file.mode&0o077)
      throw Error('Settings require a private regular SQLite file.')
  } finally {closeSync(fd)}
  const db=new DatabaseSync(path,{allowExtension:false})
  try {
    db.exec('PRAGMA busy_timeout=1500; PRAGMA trusted_schema=OFF')
    const version=db.prepare('PRAGMA user_version').get().user_version
    if (version>1) throw Error('Settings require a newer catalog.')
    if (!version) {
      db.exec(`BEGIN IMMEDIATE;
        CREATE TABLE IF NOT EXISTS settings(
          id INTEGER PRIMARY KEY CHECK(id=1),
          revision INTEGER NOT NULL CHECK(revision>=0),
          body TEXT NOT NULL CHECK(json_type(body)='object')
        ) STRICT;`)
      db.prepare('INSERT OR IGNORE INTO settings VALUES(1,0,?)').run(JSON.stringify(defaults))
      db.exec('PRAGMA user_version=1; COMMIT')
    }
    return db
  } catch(error) {db.close();throw error}
}

function snapshot(db) {
  const row=db.prepare('SELECT revision,body FROM settings WHERE id=1').get()
  if (!row || !Number.isSafeInteger(row.revision)) throw Error('Invalid settings database.')
  let body
  try {body=JSON.parse(row.body)} catch {throw Error('Invalid settings database.')}
  return {revision:row.revision,...validate(body)}
}

export function readSettings(root) {
  const db=connect(root)
  try {return snapshot(db)} finally {db.close()}
}

export function updateSettings(root,patch,expectedRevision) {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision<0) invalid('A settings revision is required.')
  const db=connect(root)
  try {
    db.exec('BEGIN IMMEDIATE')
    const {revision,...current}=snapshot(db)
    if (expectedRevision!==revision) throw Object.assign(Error('Settings changed. Read the latest revision and retry.'),
      {code:'SETTINGS_CONFLICT'})
    const next=merge(current,patch)
    if (revision===Number.MAX_SAFE_INTEGER) throw Error('Settings revision exhausted.')
    db.prepare('UPDATE settings SET revision=revision+1, body=? WHERE id=1').run(JSON.stringify(next))
    db.exec('COMMIT')
    return {revision:revision+1,...next}
  } finally {
    // Closing SQLite rolls back a failed transaction.
    db.close()
  }
}
