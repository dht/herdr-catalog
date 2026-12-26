import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,writeFileSync,renameSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {watchWebKit} from '../scripts/watch-webkit.mjs'

test('WebKit watcher catches edits, atomic saves and new assets, and stops on request', async t=>{
  const root=mkdtempSync(join(tmpdir(),'clay-watch-'))
  const dirs=['shared/mods/clay-library','webkit/mods/clay-spaces','layouts/clay','projects/scene/src','packages/company-three/src/molecules']
  for(const name of dirs)mkdirSync(join(root,name),{recursive:true})
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  let count=0, event
  const close=watchWebKit(root,()=>{ count++;event?.() },60)
  t.after(close)
  assert.equal(count,1)
  async function change(fn) {
    await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('No change received')),3000)
      event=()=>{clearTimeout(timeout);resolve()}
      fn()
    })
  }
  const tmp=join(root,dirs[1],'.save')
  await change(()=>writeFileSync(join(root,dirs[0],'new.svg'),'<svg/>'))
  await change(()=>{writeFileSync(tmp,'// update');renameSync(tmp,join(root,dirs[1],'main.js'))})
  await change(()=>writeFileSync(join(root,dirs[2],'webkit.json'),'{}'))
  await change(()=>writeFileSync(join(root,dirs[1],'photo.png'),'asset'))
  await change(()=>writeFileSync(join(root,dirs[1],'tools.html'),'<title>A</title>'))
  await change(()=>writeFileSync(join(root,dirs[3],'Company.tsx'),'export {}'))
  await change(()=>writeFileSync(join(root,dirs[4],'WorkerBot.tsx'),'export {}'))
  close()
  const last=count
  writeFileSync(join(root,dirs[2],'webkit.json'),'{ }')
  await new Promise(r=>setTimeout(r,130))
  assert.equal(count,last)
})
