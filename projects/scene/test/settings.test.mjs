import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {chmodSync,copyFileSync,existsSync,linkSync,mkdirSync,mkdtempSync,readFileSync,rmSync,
  statSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {readSettings,updateSettings} from '../server/settings.mjs'

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'clay-settings-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const db=join(root,'private','clay-settings.sqlite')
  const file=join(root,'private','clay-settings.json')
  return {root,db,file}
}

test('a new catalog has local speech defaults, separate private storage and no implicit export',t=>{
  const {root,db,file}=fixture(t)
  const state=readSettings(root)
  assert.deepEqual(state,{revision:0,providers:['codex','omp'],workspaces:{},
    pa:{voice:'mac',voiceId:'EXAVITQu4vr4xnSDxMaL',volume:.65,minSeconds:120,maxSeconds:300}})
  assert.equal(statSync(db).mode & 0o777,0o600)
  assert.equal(existsSync(file),false)
  assert.equal(existsSync(join(root,'private','company')),false)
  state.providers.pop()
  assert.deepEqual(readSettings(root).providers,['codex','omp'])
})

test('revision checks prevent a stale dashboard from overwriting CLI settings',t=>{
  const {root}=fixture(t)
  const state=updateSettings(root,{pa:{voice:'elevenlabs',volume:0},workspaces:{
    'a/b:3':{providers:['claude']},other:{providers:['omp']}}},0)
  assert.equal(state.pa.minSeconds,120)
  assert.equal(state.revision,1)
  for (const revision of [undefined,-1,1.2,'1',Infinity])
    assert.throws(()=>updateSettings(root,{providers:['omp']},revision),{code:'SETTINGS_INVALID'})
  assert.throws(()=>updateSettings(root,{providers:['omp']},0),{code:'SETTINGS_CONFLICT'})
  assert.deepEqual(readSettings(root),state)
  const next=updateSettings(root,{providers:['omp','claude'],workspaces:{'a/b:3':null}},1)
  assert.equal(next.revision,2)
  assert.deepEqual(next.workspaces,{other:{providers:['omp']}})
  assert.deepEqual(next.pa,state.pa)
  assert.deepEqual(readSettings(root),next)
})

test('unrecognized keys and invalid values never modify the accepted snapshot',t=>{
  const {root}=fixture(t)
  const before=readSettings(root)
  for (const patch of [null,{},[],{pa:null},{pa:{key:'sentinel'}},{pa:{voiceId:'invalid'}},
    {pa:{voice:'other'}},{pa:{minSeconds:301}},{pa:{maxSeconds:1.2}},{pa:{volume:Infinity}},
    {pa:{volume:'0.3'}},{pa:{volume:-1}},{workspaces:{bad:{token:'sentinel'}}},{providers:[]},
    {providers:['codex','codex']},{providers:['unknown']},{workspaces:{'bad id':null}},
    JSON.parse('{"workspaces":{"__proto__":{"providers":["omp"]}}}'),{revision:0}]){
    assert.throws(()=>updateSettings(root,patch,0),{code:'SETTINGS_INVALID'})
  }
  assert.deepEqual(readSettings(root),before)
})

test('refuse redirected, shared, insecure or newer settings stores',t=>{
  const {root,db}=fixture(t)
  mkdirSync(dirname(db),{mode:0o700})
  const target=join(root,'original')
  writeFileSync(target,'untouched',{mode:0o600})
  symlinkSync(target,db)
  assert.throws(()=>readSettings(root))
  rmSync(db)
  linkSync(target,db)
  assert.throws(()=>readSettings(root))
  rmSync(db)
  assert.equal(readFileSync(target,'utf8'),'untouched')
  readSettings(root)
  chmodSync(db,0o644)
  assert.throws(()=>readSettings(root))
  chmodSync(db,0o600)
  const store=new DatabaseSync(db)
  store.exec('PRAGMA user_version=100')
  store.close()
  assert.throws(()=>readSettings(root),/newer catalog/)
})

test('the CLI exports a private snapshot, rejects stale edits and applies a fresh one',t=>{
  const {root,file}=fixture(t)
  for (const rel of ['scripts/settings.mjs','projects/scene/server/settings.mjs']) {
    mkdirSync(dirname(join(root,rel)),{recursive:true})
    copyFileSync(new URL('../../../'+rel,import.meta.url),join(root,rel))
  }
  const entry=join(root,'linked.mjs')
  symlinkSync(join(root,'scripts/settings.mjs'),entry)
  function run(status,...args){
    const result=spawnSync(process.execPath,[entry,...args],{cwd:root,encoding:'utf8',timeout:5000})
    assert.equal(result.status,status,result.stderr)
    assert.doesNotMatch(result.stderr+result.stdout,/sentinel/)
    return result.stdout ? JSON.parse(result.stdout) : null
  }
  assert.equal(run(0,'get').revision,0)
  assert.equal(run(0,'dump').revision,0)
  assert.equal(statSync(file).mode & 0o777,0o600)
  assert.equal(run(0,'set','pa.volume','0.4','--revision','0').pa.volume,.4)
  run(3,'apply')
  assert.equal(run(0,'workspace','local','omp,claude','--revision','1').revision,2)
  assert.deepEqual(run(0,'workspace','local','inherit','--revision','2').workspaces,{})
  run(0,'dump')
  const data=JSON.parse(readFileSync(file,'utf8'))
  data.pa.maxSeconds=240
  writeFileSync(file,JSON.stringify(data))
  assert.equal(run(0,'apply').pa.maxSeconds,240)
  writeFileSync(file,'{"sentinel": invalid')
  run(1,'apply')
  run(2,'set','pa.volume','0.3')
  assert.equal(run(0,'get').revision,4)
})
