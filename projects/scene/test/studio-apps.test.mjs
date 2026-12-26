import {test} from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {fileURLToPath} from 'node:url'
import {studioApi,revise} from '../server/studio.mjs'
import {request} from './local-request.mjs'

const root=fileURLToPath(new URL('../../../',import.meta.url))
const host='127.0.0.1:5186',origin='http://'+host
async function page(handle,name){
  return new Promise((resolve,reject)=>handle({url:'/studio/'+name,method:'GET',socket:{remoteAddress:'127.0.0.1'},headers:{host}},
    {writeHead(status){assert.equal(status,200)},end:resolve},reject).catch(reject))
}

test('all app pages receive the assistant before their own script and share no client keys',async()=>{
  const handle=studioApi(root)
  for(const name of ['post','image','audio','video','character']){
    const html=await page(handle,name)
    assert.match(html,/<script>\([\s\S]+installAppAssistant/)
    assert.ok(html.indexOf('installAppAssistant')<html.indexOf('</script>'))
    assert.doesNotMatch(html,/ELEVENLABS_API_KEY|BYTEDANCE_API_KEY|OPENAI_API_KEY/)
    if(html.includes('http-equiv="Content-Security-Policy"'))assert.match(html,/connect-src 'self'/)
  }
})
test('native app edits require review, send only selected text and allow rejection and undo',async t=>{
  const changes=[]
  const api=studioApi(root,{revise:async(_,body)=>{changes.push(body);return {replacement:'Revised'}}})
  const url='/api/studio/revise'
  const {window:w}=new JSDOM(await page(api,'post'),{url:origin+'/studio/post#short-post',runScripts:'outside-only'})
  t.after(()=>w.close())
  const $=s=>w.document.querySelector(s)
  w.fetch=async (route,opts)=>{
    assert.equal(route,url)
    const result=await request(api,{url:route,headers:{host,origin,'x-clay-studio':opts.headers['X-Clay-Studio']},body:opts.body})
    return {ok:result.code===200,json:async()=>result}
  }
  for(const script of w.document.scripts)w.eval(script.textContent)
  const ui=Array.from(w.document.body.children).find(el=>el.shadowRoot).shadowRoot
  const control=id=>ui.getElementById(id)
  const type=(i,value)=>{const field=w.document.querySelectorAll('#blocks textarea')[i];field.focus();field.value=value;field.oninput()}
  type(0,'Initial')
  $('#add-block').click()
  type(1,'Unselected')
  $('.ask').click()
  control('prompt').value='Change the wording'
  control('preview').click()
  assert.equal(changes.length,0)
  await control('send').onclick()
  assert.equal(changes.length,1)
  assert.equal(changes[0].text,'Initial')
  assert.equal(changes[0].confirmed,true)
  assert.ok(!JSON.stringify(changes).includes('Unselected'))
  assert.equal($('#blocks textarea').value,'Initial')
  control('apply').click()
  assert.equal($('#blocks textarea').value,'Revised')
  $('#undo-edit').click()
  assert.equal($('#blocks textarea').value,'Initial')
  for(const headers of [{host,origin},{host,origin:'https://invalid.example'}])
    assert.equal((await request(api,{url,body:{},headers})).code,403)
  assert.equal(changes.length,1)
})
test('revision adapter rejects unsafe selections, missing approval, and incomplete output',async()=>{
  const input={instruction:'Shorten',label:'Post',text:'Hello there',confirmed:true}
  let calls=0
  const send=async(url,opts)=>{
    calls++
    assert.equal(url,'https://api.openai.com/v1/responses')
    assert.equal(JSON.parse(opts.body).store,false)
    return {ok:true,json:async()=>({status:'completed',output:[
      {type:'message',content:[{type:'output_text',text:'{"replacement":"Hello"}'}]}]})}
  }
  for(const patch of [{confirmed:false},{text:'password: test'},{instruction:''},{label:'x'.repeat(801)}])
    await assert.rejects(revise(root,{...input,...patch},send,'test'),{code:400})
  assert.equal(calls,0)
  assert.deepEqual(await revise(root,input,send,'test'),{replacement:'Hello'})
  await assert.rejects(revise(root,input,async()=>({ok:true,json:async()=>({status:'incomplete'})}),'test'))
})

test('the recovery gallery works without scene imports and opens every App Library flavor',async t=>{
  const html=await page(studioApi(root),'gallery')
  assert.doesNotMatch(html,/installAppAssistant|src="https?:|\/node_modules\//)
  const dom=new JSDOM(html,{url:origin+'/studio/gallery',runScripts:'dangerously'})
  t.after(()=>dom.window.close())
  const {document,WheelEvent}=dom.window
  const cards=[...document.querySelectorAll('article')]
  const {widgets}=await import('../../../webkit/mods/clay-library/widgets.js')
  assert.equal(cards.length,widgets.length)
  for(const [i,card] of cards.entries()){
    const app=widgets[i]
    assert.equal(card.querySelector('strong').textContent,app.gridTitle)
    assert.match(card.querySelector('img').src,/^data:image\/png;base64,iVBOR/)
    for(const flavor of app.flavors){
      const link=card.querySelector('a')
      assert.equal(link.hash,'#'+flavor.id)
      assert.equal(link.origin,origin)
      assert.equal(card.querySelector('span').textContent,flavor.name)
      assert.match(await page(studioApi(root),link.pathname.split('/').at(-1)),/installAppAssistant/)
      card.querySelector('button:last-child').click()
    }
  }
  const video=cards.find(c=>c.querySelector('strong').textContent==='Video')
  assert.equal(video.querySelector('a').href,origin+'/studio/video#shot')
  video.dispatchEvent(new WheelEvent('wheel',{deltaY:60,cancelable:true}))
  assert.equal(video.querySelector('a').href,origin+'/studio/video#storyboard')
})

test('WebKit Vite middleware serves the App Library gallery independently of React',async t=>{
  const {createServer}=await import('vite')
  const {mkdtemp,rm}=await import('node:fs/promises')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const {IncomingMessage,ServerResponse}=await import('node:http')
  const {Socket}=await import('node:net')
  const cacheDir=await mkdtemp(join(tmpdir(),'clay-gallery-'))
  const vite=await createServer({root:join(root,'projects/scene'),cacheDir,logLevel:'error',
    server:{host:'127.0.0.1',port:5186,middlewareMode:true,watch:null,hmr:false,ws:false},
    optimizeDeps:{noDiscovery:true,include:[]}})
  t.after(async()=>{await vite.close();await rm(cacheDir,{recursive:true,force:true})})
  const html=await new Promise((resolve,reject)=>{
    const socket=new Socket()
    Object.defineProperty(socket,'remoteAddress',{value:'127.0.0.1'})
    const req=new IncomingMessage(socket)
    req.method='GET'
    req.url='/studio/gallery'
    req.headers={host}
    const res=new ServerResponse(req)
    res.end=chunk=>{socket.destroy();resolve(chunk)}
    vite.middlewares(req,res,err=>reject(err??Error('Missing gallery')))
  })
  const dom=new JSDOM(html,{url:origin+'/studio/gallery',runScripts:'dangerously'})
  t.after(()=>dom.window.close())
  assert.equal(dom.window.document.querySelectorAll('article').length,7)
  assert.equal(dom.window.document.querySelector('a[href="/studio/video#shot"]').textContent,'Video')
})
