import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {JSDOM} from 'jsdom'
import {createServer} from 'vite'
import react from '@vitejs/plugin-react'

const root=fileURLToPath(new URL('../',import.meta.url))
const columns=[
  {name:'id',type:'INTEGER',primaryKey:true,notNull:true},
  {name:'status',type:'TEXT',primaryKey:false,notNull:false},
]

test('SQLite viewer reads allowlisted tables through the local API',async t=>{
  const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost:5173/?view=sqlite',pretendToBeVisual:true})
  globalThis.window=dom.window
  globalThis.document=dom.window.document
  window.localStorage.setItem('scratchpad.color-scheme','light')
  const cacheDir=await mkdtemp(join(tmpdir(),'clay-scene-test-'))
  const server=await createServer({
    cacheDir,
    configFile:false,root,plugins:[react()],logLevel:'error',
    server:{middlewareMode:true,ws:false,hmr:false,watch:null},
    optimizeDeps:{noDiscovery:true,include:[]},
  })
  t.after(async()=>{
    const {mount}=await server.ssrLoadModule('/src/mount.tsx')
    const {flushSync}=await import('react-dom')
    flushSync(()=>mount(null))
    await server.close()
    await rm(cacheDir,{recursive:true,force:true})
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })

  const requests=[]
  let count=52,empty=false,fail=false,slow
  window.fetch=async(path,options)=>{
    requests.push({path,options})
    if(fail)return Response.json({error:'internal details'},{status:503})
    if(path==='/api/company/sqlite')return Response.json({stores:empty?[]:[
      {id:'sites',title:'Active sites',tables:[{name:'sites',count},{name:'milestones',count:0}]},
      {id:'company',title:'Company',tables:[{name:'events',count:1}]},
    ]})
    const params=new URL(path,window.location).searchParams
    const table=params.get('table')
    if(table==='events')return Response.json({columns,rows:[[9,'done']],total:1})
    if(table==='milestones'){
      if(slow)await slow
      return Response.json({columns,rows:[],total:0})
    }
    const offset=Number(params.get('offset')),limit=Number(params.get('limit'))
    const rows=Array.from({length:Math.min(limit,count-offset)},(_,i)=>[offset+i+1,i?'active':null])
    return Response.json({columns,rows,total:count})
  }
  const get=selector=>document.querySelector(selector)
  const select=(label,value)=>{
    const el=get('select[aria-label="'+label+'"]')
    el.value=value
    el.dispatchEvent(new window.Event('change',{bubbles:true}))
  }
  const button=label=>get('button[aria-label="'+label+'"]')
  async function expect(selector){
    for(let i=0;i<200;i++){
      const node=get(selector)
      if(node)return node
      await wait(5)
    }
    assert.fail('Missing '+selector)
  }
  const module=await server.ssrLoadModule('/src/SQLiteViewer.tsx')
  assert.equal(typeof module.SQLiteViewer,'function')
  await expect('table[aria-label="sites rows"]')
  assert.equal(get('.sq').dataset.theme,'light')
  assert.equal(document.querySelectorAll('tbody tr').length,50)
  assert.equal(get('tbody td:last-child').textContent,'NULL')
  assert.equal(get('footer [role=status]').textContent,'1–50 of 52 rows')
  assert.equal(button('Previous page').disabled,true)
  assert.equal(requests[1].path,'/api/company/sqlite?store=sites&table=sites&offset=0&limit=50')

  await t.test('paging, schema and refresh after rows are removed',async()=>{
    button('Next page').click()
    await expect('button[aria-label="Next page"]:disabled')
    assert.equal(get('footer [role=status]').textContent,'51–52 of 52 rows')
    assert.equal(get('tbody td').textContent,'51')
    assert.match(requests.at(-1).path,/offset=50&limit=50/)
    count=2
    button('Refresh').click()
    await expect('button[aria-label="Previous page"]:disabled')
    assert.equal(get('footer [role=status]').textContent,'1–2 of 2 rows')
    const before=requests.length
    get('[role=group] button:last-child').click()
    await expect('table[aria-label="sites schema"]')
    assert.equal(get('tbody tr').textContent,'idINTEGERYesYes')
    assert.equal(get('tbody tr:last-child').textContent,'statusTEXTNoNo')
    assert.equal(requests.length,before)
    get('[role=group] button').click()
    await expect('table[aria-label="sites rows"]')
    select('Rows per page','25')
    await expect('footer')
    assert.match(requests.at(-1).path,/limit=25/)
  })

  await t.test('empty table, switching stores and abandoning a pending read',async()=>{
    get('aside button:last-child').click()
    await expect('table[aria-label="milestones rows"]')
    assert.match(get('[role=status]').textContent,/No rows/)
    select('Table','sites')
    await expect('table[aria-label="sites rows"]')
    let release
    slow=new Promise(resolve=>{release=resolve})
    select('Table','milestones')
    await expect('section[aria-busy=true]')
    const pending=requests.at(-1)
    assert.match(pending.path,/table=milestones/)
    select('Store','company')
    await expect('table[aria-label="events rows"]')
    assert.equal(pending.options.signal.aborted,true)
    release()
    await wait(10)
    assert.equal(get('tbody td:last-child').textContent,'done')
    assert.equal(get('footer [role=status]').textContent,'1–1 of 1 row')
  })

  await t.test('safe error display, retry and empty catalog',async()=>{
    fail=true
    button('Refresh').click()
    const alert=await expect('[role=alert]')
    assert.doesNotMatch(alert.textContent,/internal details/)
    fail=false
    empty=true
    alert.querySelector('button').click()
    await expect('section[aria-busy=false] [role=status]')
    assert.match(get('[role=status]').textContent,/No SQLite tables/)
    assert.equal(get('table'),null)
  })

  for(const {path,options} of requests){
    assert.match(path,/^\/api\/company\/sqlite(?:\?|$)/)
    assert.equal(options.method,'GET')
    assert.equal(options.headers['x-clay-company'],'1')
    assert.equal(options.redirect,'error')
    assert.equal(options.cache,'no-store')
    assert.equal(options.body,undefined)
  }
})
