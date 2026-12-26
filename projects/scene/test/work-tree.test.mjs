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

test('WebKit Work tree only shows the server overview and keeps open branches on refresh',async t=>{
  const root=fileURLToPath(new URL('../',import.meta.url))
  const dom=new JSDOM('<div id="root"></div>',{url:'http://127.0.0.1:5186/?view=company&panel=tree',pretendToBeVisual:true})
  globalThis.window=dom.window
  globalThis.document=dom.window.document
  globalThis.location=window.location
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
    delete globalThis.location
  })

  const board={
    goals:[{id:'a',title:'Product'},{id:'b',title:'Research'}],
    efforts:[{id:'build',title:'First build',goal:'a'}],
    tickets:[{id:'demo',title:'Demo',effort:'build',status:'blocked'},
      {id:'setup',title:'Setup',effort:'build',status:'done'}],
    sessions:[],attention:[],history:[]
  }
  const worker={id:'w',name:'Ada',role:'Reviewer',status:'working',goal:'a',ticket:'demo'}
  const assignments=[worker,worker,{...worker,id:'other',name:'Pat',goal:'b'}]
  let fail=true
  const get=t.mock.method(globalThis,'fetch',async()=>fail?new Response('',{status:503}):
    Response.json({revision:1,board,assignments}))
  const one=selector=>document.querySelector(selector)
  const all=selector=>[...document.querySelectorAll(selector)]
  const refresh=()=>document.dispatchEvent(new window.Event('visibilitychange'))
  async function expect(selector,text){
    for(let i=0;i<200;i++){
      const node=one(selector)
      if(node&&(!text||node.textContent.includes(text)))return node
      await wait(5)
    }
    assert.fail('Missing '+selector)
  }

  await server.ssrLoadModule('/src/entry.tsx')
  await expect('.wt [role=status]','unavailable')
  assert.equal(document.title,'Work tree · Clay')
  assert.equal(one('nav [aria-current]').title,'Work tree')
  assert.equal(get.mock.calls[0].arguments[0],'/api/company/overview')
  assert.match(one('.wt').textContent,/unavailable/)
  assert.equal(one('.wt li'),null)
  fail=false
  refresh()
  await expect('.wt header')
  assert.equal(one('.wt header p').textContent,'2 sites · 1 milestone · 2 tickets · 2 agents')
  assert.equal(all('details[open]').length,0)
  assert.equal(all('[data-status=blocked]').length,3)
  assert.equal(one('[data-kind=Site] .wt-count').textContent,'0/1 milestone done · 1 agent')
  assert.equal(one('[data-kind=Milestone] .wt-count').textContent,'1/2 tickets done · 1 agent')
  assert.equal(all('[data-kind=Agent]').length,2)
  assert.match(one('[data-kind=Ticket] [data-kind=Agent]').textContent,/Ada · Reviewerworking/)
  assert.match(one('[data-kind=Site]>details>ul>[data-kind=Agent]').textContent,/Pat/)
  one('summary').click()
  assert.equal(all('details[open]').length,1)
  one('button').click()
  assert.equal(all('details[open]').length,4)

  board.tickets[0].status='done'
  board.sample=true
  refresh()
  await expect('.wt header strong')
  assert.match(one('.wt header').textContent,/Sample board/)
  assert.equal(all('details[open]').length,4)
  assert.equal(one('[data-kind=Site] .wt-count').textContent,'1/1 milestone done · 1 agent')
  assert.equal(all('[data-status=blocked]').length,0)
  one('button:last-child').click()
  assert.equal(all('details[open]').length,0)
  fail=true
  refresh()
  assert.match((await expect('.wt [role=status]')).textContent,/last synced/)
  assert.equal(all('[data-kind=Site]').length,2)
})
