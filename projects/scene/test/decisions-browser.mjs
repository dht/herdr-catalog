// Run in a separate Node process with --experimental-vm-modules. Execute Vite's
// actual client modules, including optimized dependencies, in a browser realm.
import { SourceTextModule } from 'node:vm'
import assert from 'node:assert/strict'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { fileURLToPath } from 'node:url'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { JSDOM } from 'jsdom'
import { createServer } from 'vite'

const root=fileURLToPath(new URL('../',import.meta.url))
const board=JSON.parse(await readFile(join(root,'../../herdr/data/state.example.json'),'utf8'))
const cacheDir=await mkdtemp(join(root,'node_modules/.decision-test-'))
const vite=await createServer({root,cacheDir,logLevel:'error',
  server:{middlewareMode:true,watch:null,hmr:false,ws:false,preTransformRequests:false}})

function fetchModule(path){
  // Vite normally supplies this transport via a websocket. No listener is
  // required to load styles or exercise the page.
  // jsdom parses @layer but omits the enclosed rules from computed styles.
  // Present the actual xyflow layer rules directly in this test window.
  if(path==='/@vite/client')return `
    export const createHotContext=()=>({accept(){},prune(){},data:{}}), removeStyle=()=>{}
    export function updateStyle(id,css) {
      const el=document.createElement('style')
      el.dataset.viteDevId=id
      el.textContent=css
      document.head.append(el)
      if(css.includes('@layer xyflow')) {
        const rules=Array.from(el.sheet.cssRules)
        el.textContent=rules.flatMap(rule=>rule.name==='xyflow'
          ? Array.from(rule.cssRules,child=>child.cssText) : [rule.cssText]).join(' ')
      }
    }`
  return new Promise((resolve,reject)=>{
    const socket=new Socket()
    const req=new IncomingMessage(socket)
    req.method='GET';req.url=path;req.headers={host:'localhost:5173',accept:'*/*'}
    const res=new ServerResponse(req)
    let text=''
    res.write=chunk=>{text+=chunk;return true}
    res.end=chunk=>{
      if(chunk)text+=chunk
      if(res.statusCode!==200) reject(Error(path+' returned '+res.statusCode))
      else resolve(text)
      socket.destroy()
      return res
    }
    vite.middlewares(req,res,err=>reject(err??Error('Missing '+path)))
  })
}

async function run(view,savedTheme,empty=false,{query='',speech=false,port=5173}={}){
  const url='http://localhost:'+port+'/'+(query==='root'?'':'?view='+view+query)
  const dom=new JSDOM('<main id="root"></main>',{url,runScripts:'outside-only',pretendToBeVisual:true})
  dom.window.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}})
  if(view==='flow' || view==='studio'){
    dom.window.ResizeObserver=class { observe(){} unobserve(){} disconnect(){} }
    dom.window.DOMMatrixReadOnly=class { m22=1 }
    dom.window.SVGElement.prototype.getBBox=()=>({x:0,y:0,width:40,height:16})
    dom.window.HTMLElement.prototype.scrollIntoView=()=>{}
    for(const [key,value] of Object.entries({clientHeight:820,offsetWidth:1440,offsetHeight:820}))
      Object.defineProperty(dom.window.HTMLElement.prototype,key,{get(){return value}})
  }
  if(view==='graph'||view==='spatial'){
    dom.window.ResizeObserver=class {observe(){} unobserve(){} disconnect(){}}
  }
  if(savedTheme) dom.window.localStorage.setItem('scratchpad.color-scheme',savedTheme)
  const context=dom.getInternalVMContext()
  const {document}=dom.window
  // jsdom has no layout engine. Supply the measured desktop grid width.
  Object.defineProperty(dom.window.HTMLElement.prototype,'clientWidth',{get(){return this.className==='mail'?1600:this.className==='sheet'?1000:['flow','studio'].includes(view)?1440:0}})
  if(view==='gantt')Object.defineProperty(dom.window.HTMLElement.prototype,'offsetWidth',{get(){
    if(this.className==='label')return 300
    if(this.className==='calendar')return this.querySelector('.axis').childElementCount*50
    return 0
  }})
  const cache=new Map(), seen=[]
  const snapshot={token:'fixture',records:[{
    id:'alpha',revision:'r1',title:'Use this layout?',asker:'worker',context:'Test only',
    kind:'approval',createdAt:'2026-01-01T00:00:00Z',status:'pending',
  }]}
  // Exercise the real page without WebGL, a live roster or audible output.
  const spoken=[],queueRequests=[]
  const queued={id:'00000000-0000-4000-a000-000000000001',text:'A test announcement is ready.'}
  if(view==='company'){
    if(speech){
      dom.window.SpeechSynthesisUtterance=class extends dom.window.EventTarget {
        constructor(text){super();this.text=text}
      }
      dom.window.speechSynthesis={
        speaking:false,pending:false,paused:false,
        getVoices:()=>[{name:'Test',lang:'en-US',localService:true,default:true}],
        speak(line){spoken.push(line.text);this.speaking=true;this.current=line;line.onstart?.()},
        finish(){this.speaking=false;this.current.onend()},
        cancel(){this.speaking=false}
      }
    }
    dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true}
    const agent={id:'w2',name:'Sol',project:0,status:'idle',role:'Builder',team:'Blue'}
    const template={id:'pr-reviewer',name:'PR reviewer'}
    Object.assign(snapshot,{revision:1,first:1,templates:[template],projects:['Blue','Orange','Purple'],
      tickets:[],engines:{},maxActive:3,results:{},storageError:false,
      settings:{revision:1,pa:{voice:'mac',voiceId:'',volume:.65,minSeconds:120,maxSeconds:300}},
      history:[{at:Date.now(),revision:1,workers:[agent],label:'Opened'}]})
  }
  const suggestion='Try a short pilot.\nשלום 🎨'
  snapshot.records.push({...snapshot.records[0],id:'beta',kind:'text',title:'Recommend a plan',suggestion},
    {...snapshot.records[0],id:'gamma',kind:'text',title:'Plain reply'})
  Object.assign(dom.window,{TextDecoder,TextEncoder,structuredClone,
    fetch:async(path,options)=>{
      if(['graph','spatial','gantt'].includes(view)){
        assert.equal(path,'/api/company/overview')
        assert.equal(options.headers['x-clay-company'],'1')
        seen.push(path)
        const ticket=board.tickets[0]
        const goal=board.efforts.find(e=>e.id===ticket?.effort)?.goal
        const assignment={id:'w1',name:'Test agent',role:'Reviewer',status:'idle',goal,ticket:ticket?.id}
        return Response.json({revision:1,board:empty?{goals:[],efforts:[],tickets:[],history:[],sessions:[],attention:[]}:board,
          assignments:empty?[]:[assignment]})
      }
      if(view==='company'){
        if(path==='/api/company/events')return new Response(new ReadableStream(),{headers:{'content-type':'text/event-stream'}})
        if(path==='/api/company/pa/queue'){
          assert.equal(options.method,'POST')
          assert.equal(options.headers['x-clay-token'],'fixture')
          assert.equal(options.headers['x-clay-company'],'1')
          const body=JSON.parse(options.body)
          queueRequests.push(body)
          return Response.json(body.action==='claim'?{message:queued}:{ok:true})
        }
        assert.equal(path,'/api/company')
        if(options.method==='POST'){
          const {commandId,...body}=JSON.parse(options.body)
          assert.match(commandId,/^[a-f0-9-]{36}$/)
          assert.equal(options.headers['x-clay-token'],'fixture')
          seen.push(body)
          snapshot.revision++
          const worker={...snapshot.history[0].workers[0],project:body.project,template:body.template,role:'PR reviewer'}
          snapshot.history.push({revision:snapshot.revision,workers:[worker],label:'Sol · PR reviewer → Orange',at:Date.now()})
        }
        return Response.json({...snapshot,history:snapshot.history.filter(h=>h.revision>Number(options.headers['x-clay-after']||0))})
      }
      if(view==='studio'){
        assert.equal(path,'/api/flow/route')
        assert.equal(options.headers['X-Clay-Route'],'1')
        seen.push(options.method)
        return Response.json({target:'qa',reason:'Verify the checks.'})
      }
      assert.equal(path,'/api/inbox')
      seen.push(options.method)
      if(options.method==='POST'){
        assert.equal(options.headers['X-Clay-Token'],'fixture')
        assert.deepEqual(JSON.parse(options.body),{id:'alpha',revision:'r1',answer:'approve'})
        Object.assign(snapshot.records[0],{status:'resolved',answer:'approve'})
      }
      return Response.json(snapshot)
    }})
  let failed
  dom.window.console.error=(...args)=>{failed=Error(args.join(' '))}
  function link(specifier,ref){
    const href=new URL(specifier,ref?.identifier??url)
    assert.equal(href.origin,new URL(url).origin)
    if(!cache.has(href.href)){
      cache.set(href.href,(async()=>{
        const source=view==='company'&&href.pathname.endsWith('/src/CompanyCity.tsx')
          ? 'export const ticketMime="test"; export function CompanyCity(props){window.city=props;return null}'
          : empty&&href.pathname.endsWith('/herdr/data/state.example.json')
          ? 'export default {sample:true,goals:[],efforts:[],tickets:[],history:[]}'
          : await fetchModule(href.pathname+href.search)
        return new SourceTextModule(source,{context,identifier:href.href,importModuleDynamically:load,
          initializeImportMeta(meta){meta.url=href.href}})
      })())
    }
    return cache.get(href.href)
  }
  async function load(specifier,ref){
    const module=await link(specifier,ref)
    if(module.status==='unlinked')await module.link(link)
    await module.evaluate()
    return module
  }
  async function expect(selector){
    for(let i=0;i<500;i++){
      if(failed) throw failed
      const found=document.querySelector(selector)
      if(found)return found
      await wait(15)
    }
    throw Error('Missing '+selector+' in '+view+' '+document.body.textContent.slice(0,100))
  }
  try {
    await load(view==='flow'?'/src/archive/DecisionFlow.tsx':view==='inbox'?'/src/archive/Inbox.tsx':view==='openui'?'/src/archive/OpenUIDemo.tsx':'/src/entry.tsx')
    if(view==='company'){
      await expect('.co-fps')
      assert.equal(dom.window.city.progressBars,port===5186)
      assert.equal(dom.window.city.workbenches,port===5186)
      if(port===5186){
        await expect('.co-pa-toggle')
        // Site edits have no roster event. A refresh must apply them without
        // resetting the worker history or sending a command.
        snapshot.boardRevision='0123456789abcdef'
        snapshot.progress=[[{title:'Build an example',status:'active'}],[],[]]
        snapshot.projects[0]='New site title'
        document.querySelector('.co-sync').click()
        await expect('.co-sync[title*="0123456789abcdef"]')
        assert.equal(dom.window.city.projects[0],'New site title')
        dom.window.city.onProject(0)
        assert.equal((await expect('.co-site [data-status=active]')).parentElement.textContent,'active Build an example')
        assert.equal(document.querySelector('.co-site small').textContent,'No running jobs')
        snapshot.progress[0][0].status='done'
        snapshot.boardRevision='0123456789abcdee'
        document.dispatchEvent(new dom.window.Event('visibilitychange'))
        await expect('.co-site [data-status=done]')
        assert.equal(dom.window.city.progress[0][0].status,'done')
        document.querySelector('.co-site button').click()
        await expect('.company:not(:has(.co-site))')
        assert.deepEqual(seen,[])
        const drop=()=>dom.window.city.onRobotDrop('w2',1)
        drop()
        assert.equal((await expect('dialog[open] h2')).textContent,'Move Sol to Orange?')
        assert.equal(dom.window.city.onRobotDrop,undefined)
        document.querySelector('dialog button').click()
        await expect('.company:not(:has(dialog))')
        assert.deepEqual(seen,[])
        drop()
        const confirm=await expect('dialog .primary')
        assert.deepEqual(seen,[])
        confirm.click()
        for(let i=0;i<100 && dom.window.city.workers[0].project!==1;i++)await wait(10)
        assert.equal(dom.window.city.workers[0].project,1)
        assert.deepEqual(seen,[{action:'move',worker:'w2',project:1,revision:1}])
        assert.ok(!failed,failed?.message)
        console.log('WebKit robot move confirmation OK')
        return
      }
      assert.equal(dom.window.city.onRobotDrop,undefined)
      if(query.includes('controls=1')){
        await expect('.co-list')
        await expect('[aria-label="History window"]')
        await expect('[aria-label="3D renderer"]')
        assert.equal(document.querySelector('.co-pa-toggle,.co-pa-demo'),null)
        console.log('company controls OK')
        return
      }
      const page=await expect('.company.co-full')
      assert.equal(page.querySelector('header, aside, .co-time, .co-projects, select, button:not(.co-pa-toggle,.co-pa-demo,.co-pa-voice)'),null)
      assert.equal(dom.window.getComputedStyle(page).position,'fixed')
      const overlay=await expect('.co-overlay')
      assert.match(dom.window.getComputedStyle(overlay).left,/px$/)
      const toggle=await expect('.co-overlay button.co-pa-toggle[aria-pressed="false"]')
      const caption=await expect('.co-pa-caption')
      assert.equal(overlay.children.length,5)
      assert.equal(overlay.querySelectorAll('.co-pa-voice').length,2)
      assert.equal(toggle.getAttribute('aria-label'),'Company announcements')
      assert.equal(dom.window.getComputedStyle(toggle).pointerEvents,'auto')
      assert.equal(caption.getAttribute('aria-live'),speech?'off':'polite')
      assert.equal(dom.window.getComputedStyle(caption).display,'none')
      assert.equal(caption.textContent,'')
      assert.deepEqual(spoken,[])
      if(!speech)assert.match(toggle.title,/captions only/i)
      toggle.click()
      await expect('.co-pa-toggle[aria-pressed="true"]')
      assert.ok(caption.textContent.trim())
      assert.notEqual(dom.window.getComputedStyle(caption).display,'none')
      assert.deepEqual(spoken,speech?[caption.textContent]:[])
      assert.deepEqual(queueRequests,[])
      if(speech){
        dom.window.speechSynthesis.finish()
        // Let the actual three-second poll fire and deliver the fixture through
        // the mounted speaker, without any provider or local server contact.
        for(let i=0;i<400 && caption.textContent!==queued.text;i++)await wait(15)
        assert.equal(caption.textContent,queued.text)
        assert.equal(spoken.at(-1),queued.text)
        assert.deepEqual(queueRequests,[{action:'claim'}])
        dom.window.speechSynthesis.finish()
        await expect('.co-pa-caption:empty')
        assert.deepEqual(queueRequests,[{action:'claim'},{action:'played',id:queued.id}])
        console.log('company announcement queue OK')
      }
      toggle.click()
      await expect('.co-pa-toggle[aria-pressed="false"]')
      assert.equal(caption.textContent,'')
      const demo=await expect('.co-pa-demo[aria-label="Play PA demo"]')
      assert.equal(dom.window.getComputedStyle(demo).pointerEvents,'auto')
      assert.equal(demo.textContent,'PA demo')
      const beforeDemo=spoken.length
      for(let i=0;i<2;i++){
        demo.click()
        await expect('.co-pa-demo[aria-label="Stop PA demo"]')
        assert.equal(toggle.getAttribute('aria-pressed'),'false')
        assert.ok(caption.textContent.trim())
        assert.equal(spoken.length,speech?beforeDemo+i+1:0)
        if(speech)assert.equal(spoken.at(-1),caption.textContent)
        demo.click()
        await expect('.co-pa-demo[aria-label="Play PA demo"]')
        assert.equal(caption.textContent,'')
        assert.equal(toggle.getAttribute('aria-pressed'),'false')
      }
      console.log('company PA demo OK')
      assert.deepEqual(seen,[])
      if(speech){
        assert.equal(dom.window.speechSynthesis.speaking,false)
        assert.ok(!failed,failed?.message)
        console.log('company announcement toggle OK')
        return
      }
      console.log('company captions fallback OK')
      dom.window.city.onDropTemplate('unknown',1)
      await expect('[role="alert"]')
      assert.equal(document.querySelector('dialog'),null)
      const drop=()=>dom.window.city.onDropTemplate('pr-reviewer',1)
      drop()
      assert.equal((await expect('dialog[open] h2')).textContent,'Assign PR reviewer to Orange?')
      assert.equal(dom.window.city.onDropTemplate,undefined)
      document.querySelector('dialog button').click()
      await expect('.company:not(:has(dialog))')
      assert.deepEqual(seen,[])
      drop()
      const confirm=await expect('dialog .primary')
      confirm.click()
      assert.match((await expect('.co-receipt')).textContent,/PR reviewer → Orange/)
      assert.deepEqual(seen,[{action:'assign',template:'pr-reviewer',project:1,revision:1}])
      assert.equal(dom.window.city.workers[0].template,'pr-reviewer')
      assert.ok(!failed,failed?.message)
      console.log('company assignment OK')
      return
    }
    if(view==='graph'||view==='spatial'){
      await expect('main canvas')
      const pane=document.querySelector('#root > main')
      for(let i=0;i<100&&!seen.length;i++)await wait(5)
      assert.equal(seen[0],'/api/company/overview')
      assert.equal(dom.window.getComputedStyle(pane).position,'fixed')
      assert.equal(pane.querySelector('header,aside,footer,nav,.legend,.tools,.timeline'),null)
      assert.ok(!failed,failed?.message)
      console.log(view+' canvas OK')
      return
    }
    if(view==='scenes'){
      const link=await expect('a[href="?view=graph"]')
      assert.ok(link.querySelector('svg'))
      assert.deepEqual([...document.querySelectorAll('section>a')].map(el=>el.getAttribute('href')),
        ['?view=graph','?view=spatial'])
      assert.match(link.textContent,/Work graph/)
      assert.equal(document.querySelector('a[href*="view=inbox"],a[href*="view=openui"]'),null)
      assert.equal(document.querySelector('a[href="?view=company"],a[href="?view=gantt"]'),null)
      assert.deepEqual(seen,[])
      console.log('gallery client OK')
      return
    }
    if(view==='studio'){
      const stored=()=>JSON.parse(dom.window.localStorage.getItem('clay.agent-studio.v1'))
      const click=async selector=>{(await expect(selector)).click();await wait(40)}
      await expect('.as-tile')
      await click('.as-advice summary')
      assert.deepEqual(seen,[])
      await click('.as-advice button')
      assert.deepEqual(seen,['POST'])
      assert.match(document.querySelector('.as-advice').textContent,/Verify the checks/)
      const selected=()=>document.querySelector('[aria-label="Jump to step"]').value
      assert.equal(selected(),'lead')
      await click('.as-route button:last-child')
      assert.equal(selected(),'qa')
      await click('.as-nav button')
      assert.equal(selected(),'lead')
      await click('header .as-primary')
      await click('.as-empty button')
      await click('[aria-label="Add Decision"]')
      await click('[aria-label="Add Task"]')
      const draft=stored().graphs[1]
      assert.deepEqual(draft.nodes.map(n=>n.kind),['Agent','Decision','Task'])
      assert.equal(draft.edges.length,2)
      const select=document.querySelector('[aria-label="Switch flow"]')
      select.value='launch'
      select.dispatchEvent(new dom.window.Event('change',{bubbles:true}))
      await wait(40)
      assert.equal(stored().active,'launch')
      assert.equal(document.querySelectorAll('.as-tile').length,6)
      assert.deepEqual(seen,['POST'])
      assert.ok(!failed,failed?.message)
      console.log('studio client OK')
      return
    }
    if(view==='flow'){
      const control=id=>expect('[data-testid="flow-'+id+'"]')
      const click=async id=>{(await control(id)).click();await wait(20)}
      const step=number=>expect('aside [aria-label="Step '+number+' of 3"]')
      assert.ok((await control('review')).disabled)
      await expect('.react-flow__pane')
      const pane=document.querySelector('.react-flow__pane')
      assert.equal(dom.window.getComputedStyle(pane).zIndex,'1','React Flow base stylesheet missing')
      const styles=[...document.querySelectorAll('style')]
      const local=styles.find(el=>el.dataset.viteDevId?.endsWith('/decisionFlow.css'))
      assert.ok(local?.textContent.trim() && local.sheet.cssRules.length>0,'Missing Decision Flow stylesheet')
      assert.match(local.textContent,/\.df[-\s{]/)
      assert.equal(document.querySelectorAll('.react-flow__node').length,7)
      assert.equal(document.querySelector('.df-related'),null)
      const theme=await expect('button[aria-label="Dark mode"]')
      theme.click()
      await expect('.df[data-theme=light]')
      await click('node-metric-0')
      assert.match((await control('evidence')).textContent,/68.4%/)
      await click('node-hub')
      await click('choice-hold')
      await click('review')
      await step(2)
      assert.match(document.querySelector('aside h2').textContent,/Review Hold/)
      await click('edit')
      await click('node-pilot')
      assert.equal((await control('choice-pilot')).getAttribute('aria-pressed'),'true')
      await click('review')
      await click('confirm')
      await step(3)
      assert.match(document.querySelector('aside h2').textContent,/Pilot confirmed/)
      assert.equal(document.querySelectorAll('aside ol li').length,3)
      await click('reset')
      await step(1)
      assert.ok((await control('review')).disabled)
      await click('choice-launch')
      await click('review')
      await control('confirm')
      assert.match(document.querySelector('aside h2').textContent,/Review Launch/)
      assert.ok(!failed,failed?.message)
      assert.deepEqual(seen,[])
      console.log('flow client OK')
      return
    }
    if(view==='gantt'){
      const preferred=savedTheme??'dark'
      await expect('[data-theme="'+preferred+'"]')
      assert.equal(document.querySelector('.epic-timeline header'),null)
      assert.ok(document.querySelector('.epic-timeline > .tools:first-child'))
      if(!empty){
        const person=await expect('.project .assignees')
        assert.match(person.title,/Test agent · Reviewer · idle/)
        const ticket=await expect('.ticket .assignees')
        ticket.click()
        assert.match((await expect('.details')).textContent,/Test agent · Reviewer · idle/)
        ticket.click()
      }
      const theme=await expect('.theme-toggle')
      theme.click()
      const newTheme=preferred==='dark'?'light':'dark'
      await expect('[data-theme="'+newTheme+'"]')
      assert.equal(dom.window.localStorage.getItem('scratchpad.color-scheme'),newTheme)
      assert.equal(theme.getAttribute('aria-pressed'),String(newTheme==='dark'))
      dom.window.dispatchEvent(new dom.window.StorageEvent('storage',{key:'scratchpad.color-scheme',newValue:preferred}))
      await expect('[data-theme="'+preferred+'"]')
      // jsdom resolves the loaded theme tokens but leaves native scrollbar
      // painting to a real browser. Check all three interaction contrasts.
      const sheet=await expect('.sheet')
      assert.equal(sheet.tabIndex,0)
      const colors=dom.window.getComputedStyle(await expect('.epic-timeline'))
      const luminance=property=>{
        const color=colors.getPropertyValue('--scroll-'+property).trim()
        assert.match(color,/^#[a-f0-9]{6}$/i)
        const [r,g,b]=color.slice(1).match(/../g).map(hex=>parseInt(hex,16)/255)
          .map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4)
        return 0.2126*r+0.7152*g+0.0722*b
      }
      const track=luminance('track')
      let minimum=3
      for(const state of ['thumb','hover','active']){
        const thumb=luminance(state)
        const contrast=(Math.max(track,thumb)+0.05)/(Math.min(track,thumb)+0.05)
        assert.ok(contrast>=minimum,preferred+' '+state+' scrollbar contrast '+contrast)
        minimum=contrast
      }
      const prev=await expect('[aria-label="Previous week"]')
      const next=await expect('[aria-label="Next week"]')
      const date=await expect('[aria-label="Jump to date"]')
      const start=date.value
      const week=()=>document.querySelector('output').textContent
      const change=async value=>{
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(date,value)
        date.dispatchEvent(new dom.window.Event('change',{bubbles:true}))
        await expect('.date-jump input[value="'+value+'"]')
      }
      const advance=async button=>{
        assert.ok(!button.disabled)
        const old=date.value
        button.click()
        for(let i=0;i<100&&date.value===old;i++)await wait(5)
        assert.notEqual(date.value,old)
        assert.equal(document.querySelectorAll('.week[aria-current=date]').length,1)
      }
      const zoom=document.querySelectorAll('[aria-label="Timeline zoom"] button')
      if(empty){
        await expect('.empty')
        await advance(next)
        await advance(prev)
        await change('2035-12-31')
        assert.equal(week(),'W01 · 2036')
        assert.equal(document.querySelectorAll('.row.ticket,.lane .phase').length,0)
        console.log('gantt empty plan OK')
        return
      }
      const fit=async()=>{
        zoom[0].click()
        await expect('.date-jump input[value="'+start+'"]')
        assert.ok(document.querySelectorAll('.lane .phase').length>0)
      }
      await advance(prev)
      assert.ok(date.value<start)
      await change('2026-12-28')
      assert.equal(week(),'W53 · 2026')
      await advance(next)
      assert.equal(week(),'W01 · 2027')
      await advance(prev)
      assert.equal(week(),'W53 · 2026')
      await change('2040-02-29')
      assert.equal(document.querySelectorAll('.lane .phase,.lane .span').length,0)
      zoom[1].click()
      await expect('[aria-label="Timeline zoom"] button:nth-child(2)[aria-pressed=true]')
      assert.equal(date.value,'2040-02-29')
      await advance(next)
      await fit()
      for(const side of [1,-1]){
        const initial=date.value
        sheet.scrollLeft=side>0?7640:60
        sheet.dispatchEvent(new dom.window.Event('scroll'))
        await wait(50)
        assert.equal(date.value>initial,side>0)
        assert.ok(Math.abs(sheet.scrollLeft-3850)<51,'retain scroll center on window recycle')
        assert.equal(document.querySelectorAll('.axis>div').length,168)
        await fit()
      }
      document.querySelector('.date-jump button').click()
      await wait(30)
      const now=new Date()
      assert.equal(date.value,new Date(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())).toISOString().slice(0,10))
      document.querySelector('[aria-label="Filter tickets"] button:last-child').click()
      await expect('[aria-label="Filter tickets"] button:last-child[aria-pressed=true]')
      await change('2027-12-27')
      await advance(next)
      assert.equal(week(),'W01 · 2028')
      document.querySelector('[aria-label="Filter tickets"] button:first-child').click()
      await fit()
      const epic=await expect('.project button[aria-expanded=true]')
      assert.ok(epic.querySelector('svg.down'))
      epic.click()
      await expect('.project button[aria-expanded=false] svg.right')
      epic.click()
      await expect('.project button[aria-expanded=true] svg.down')
      assert.ok(!failed,failed?.message)
      console.log('gantt client OK')
      return
    }
    const button=await expect('button.confirm')
    assert.ok(button.disabled)
    const mail=document.querySelector('.mail')
    const size=()=>Number(document.querySelector('.resize-list').getAttribute('aria-valuenow'))
    assert.equal(size(),398)
    const key=async (key,expected)=>{
      document.querySelector('.resize-list').dispatchEvent(new dom.window.KeyboardEvent('keydown',{key,bubbles:true}))
      await expect('.resize-list[aria-valuenow="'+expected+'"]')
      assert.ok(mail.style.gridTemplateColumns.startsWith(expected+'px '))
    }
    await key('ArrowLeft',382)
    await key('End',990)
    await key('ArrowRight',990)
    await key('Home',260)
    await key('Enter',398)
    if(view==='openui'){
      await expect('.du-metric')
      await expect('.du-chart svg')
      document.querySelectorAll('.du-switch button')[1].click()
      await expect('path.du-trace')
    }
    if(view==='inbox'){
      const letters=document.querySelectorAll('.letter')
      const tab=(field,mods={})=>!field.dispatchEvent(new dom.window.KeyboardEvent('keydown',
        {key:'Tab',bubbles:true,cancelable:true,...mods}))
      letters[1].click()
      const input=await expect('textarea')
      assert.equal(input.placeholder,suggestion)
      assert.equal(input.value,'')
      input.focus()
      for(const modifier of ['repeat','metaKey','ctrlKey','altKey','shiftKey','isComposing']){
        assert.equal(tab(input,{[modifier]:true}),false)
        assert.equal(input.value,'')
      }
      assert.ok(document.querySelector('button.confirm').disabled)
      assert.equal(tab(input),true)
      await expect('button.confirm:enabled')
      assert.equal(input.value,suggestion)
      assert.equal(tab(input),false)
      assert.equal(document.querySelector('.du-suggestion'),null)
      const type=value=>{
        Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype,'value').set.call(input,value)
        input.dispatchEvent(new dom.window.Event('input',{bubbles:true}))
      }
      type(' ')
      await expect('button.confirm:disabled')
      assert.equal(tab(input),false)
      type('')
      const use=await expect('.du-suggestion')
      use.click()
      await expect('button.confirm:enabled')
      assert.equal(input.value,suggestion)
      assert.equal(document.activeElement,input)
      assert.ok(!seen.includes('POST'))
      letters[2].click()
      const plain=await expect('textarea[placeholder="Write your reply…"]')
      assert.equal(tab(plain),false)
      assert.equal(plain.value,'')
      assert.equal(document.querySelector('.du-suggestion'),null)
      letters[0].click()
      await expect('input[type=radio]')
    }
    document.querySelector('input[type=radio]').click()
    await expect('button.confirm:enabled')
    assert.ok(!seen.includes('POST'))
    document.querySelector('button.confirm').click()
    await expect('.answered')
    assert.equal(seen.filter(v=>v==='POST').length,view==='openui'?0:1)
    if(view==='openui'){
      document.querySelector('.demo-note button').click()
      const atlas=await expect('.letters .letter:nth-child(4)')
      atlas.click()
      await expect('.letterview .du-chart')
      assert.match(document.querySelector('.letterview').textContent,/Atlas checkout/)
      document.querySelectorAll('input[type=radio]')[1].click()
      await expect('button.confirm:enabled')
      document.querySelector('button.confirm').click()
      assert.match((await expect('.answered')).textContent,/Pilot/)
      assert.deepEqual(seen,[])
    }
    assert.ok(!failed,failed?.message)
    console.log(view+' client OK')
  } finally {dom.window.close()}
}

try {
  await run('scenes')
  await run('graph')
  await run('spatial')
  await run('company',undefined,false,{query:'root',port:5186})
  await run('company',undefined,false,{query:'root'})
  await run('company',undefined,false,{speech:true})
  await run('company',undefined,false,{query:'&controls=1'})
  await run('flow')
  await run('studio')
  await run('openui')
  await run('inbox')
  await run('gantt')
  await run('gantt','light')
  await run('gantt','dark',true)
} finally {
  await vite.close()
  await rm(cacheDir,{recursive:true,force:true})
}
