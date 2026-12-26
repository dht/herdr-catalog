import {test} from 'node:test'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const {JSDOM}=createRequire(new URL('../projects/scene/package.json',import.meta.url))('jsdom')
const file=new URL('../webkit/mods/clay-library/image-tools.html',import.meta.url)
const html=readFileSync(file,'utf8')

function open(t,mode,assistant=false) {
  const {window:w}=new JSDOM(html,{url:file.href+'#'+mode,runScripts:'outside-only'})
  t.after(()=>w.close())
  const $=id=>w.document.getElementById(id)
  const draws=[],exports=[],names=[],rotations=[],releases=[]
  w.ResizeObserver=class{observe(){}}
  w.URL.createObjectURL=()=> 'blob:local'
  w.URL.revokeObjectURL=url=>releases.push(url)
  w.HTMLAnchorElement.prototype.click=function(){names.push(this.download)}
  w.HTMLCanvasElement.prototype.toBlob=function(cb,type){exports.push([this.width,this.height,type]);cb(new w.Blob())}
  w.HTMLCanvasElement.prototype.getContext=()=>new Proxy({
    drawImage(...args){draws.push(args)},
    rotate(angle){rotations.push(angle)},
    measureText:t=>({width:t.length*32}),
    createLinearGradient:()=>({addColorStop(){}}),
    getImageData:()=>({data:new Uint8ClampedArray([100,140,190,255])})
  },{get:(o,k)=>k in o?o[k]:()=>{}})
  if(assistant) w.appAssistant={register(api){w.settingsApi=api},focus(){w.focused=true}}
  w.eval(w.document.querySelector('script').textContent+'\nwindow.app={route,adjustPixels,openFile};')
  function visit(key){w.location.hash=key;w.app.route()}
  function enter(id,value){$(id).value=value;$(id).oninput()}
  return {w,$,visit,enter,draws,exports,names,rotations,releases}
}

test('poster and pattern generate local PNGs with live palette and layout controls',t=>{
  const {w,$,visit,enter,exports,names,rotations}=open(t,'poster')
  assert.match(w.document.querySelector('meta[http-equiv]').content,/default-src 'none'/)
  assert.equal(w.document.querySelector('script[src],link[href],img[src]'),null)
  assert.equal($('dimensions').textContent,'1080 × 1350 px')
  enter('format','wide')
  $('export').click()
  visit('pattern')
  $('palettes').children[1].click()
  assert.equal($('color0').value,'#232141')
  const layout=rotations.slice(-36)
  $('shuffle').click()
  assert.notDeepEqual(layout,rotations.slice(-36))
  $('export').click()
  assert.deepEqual(exports,[[1600,900,'image/png'],[1440,1440,'image/png']])
  assert.deepEqual(names,['clay-poster.png','clay-pattern.png'])
})

test('pixel adjustments preserve alpha, allow grayscale and clamp highlights',t=>{
  const {w}=open(t,'adjust')
  const data=new Uint8ClampedArray([80,110,140,73])
  w.app.adjustPixels(data,0,0,0,0)
  assert.deepEqual([...data],[80,110,140,73])
  w.app.adjustPixels(data,0,0,-100,0)
  assert.deepEqual([...data],[106,106,106,73])
  w.app.adjustPixels(data,100,0,0,100)
  assert.deepEqual([...data],[255,255,212,73])
})

test('local file edits preserve original dimensions and use original pixels on crop export',async t=>{
  const {w,$,visit,enter,draws,exports,releases}=open(t,'adjust')
  w.Image=class{width=4000;height=3000;naturalWidth=4000;naturalHeight=3000;async decode(){}}
  await w.app.openFile({name:'<b>photo.png',type:'image/png'})
  assert.equal($('filename').textContent,'<b>photo.png')
  assert.deepEqual(releases,['blob:local'])
  assert.equal($('preview').width,1600)
  const original=draws.at(-1)[0]
  enter('brightness',30)
  $('export').click()
  visit('crop')
  assert.equal($('brightness').value,'30')
  enter('x',100);enter('y',200);enter('w',350);enter('h',300)
  $('export').click()
  assert.equal(draws.at(-1)[0],original)
  assert.deepEqual(draws.at(-1).slice(1),[100,200,350,300,0,0,350,300])
  assert.deepEqual(exports,[[4000,3000,'image/png'],[350,300,'image/png']])
  await w.app.openFile({name:'invalid.svg',type:'image/svg+xml'})
  assert.equal($('notice').hidden,false)
  assert.equal(releases.length,1)
  $('reset').click()
  assert.equal($('dimensions').textContent,'4000 × 3000 px')
})

test('crop handles scale pointer offsets to source pixels and keyboard moves stay inside the image',t=>{
  const {$,enter}=open(t,'crop')
  $('art').getBoundingClientRect=()=>({width:800,height:600})
  const box=$('cropbox')
  box.setPointerCapture=()=>{}
  box.onpointerdown({button:0,pointerId:3,target:box.querySelector('[data-edge=nw]'),clientX:10,clientY:10,preventDefault(){}})
  box.onpointermove({pointerId:3,clientX:30,clientY:40})
  box.onlostpointercapture()
  assert.equal($('x').value,'200')
  assert.equal($('y').value,'180')
  assert.equal($('dimensions').textContent,'1240 × 900 px')
  box.onkeydown({key:'ArrowRight',shiftKey:true,preventDefault(){}})
  assert.equal($('x').value,'210')
  enter('x',2000);enter('h',0)
  assert.equal($('dimensions').textContent,'1 × 1 px')
})

test('poster assistant exposes just the selected control and permits undo after a valid revision',t=>{
  const {w,$,enter}=open(t,'poster',true)
  const {context,apply}=w.settingsApi
  w.document.querySelector('[data-key=headline]').click()
  assert.ok(w.focused)
  const original=$('headline').value
  assert.deepEqual(JSON.parse(context().text),{headline:original})
  assert.throws(()=>apply('{"caption":"Wrong field"}'),/Unexpected/)
  assert.throws(()=>apply(JSON.stringify({headline:'x'.repeat(91)})),/poster/)
  apply('{"headline":"Evening light"}')
  assert.equal($('headline').value,'Evening light')
  $('undo-settings').click()
  assert.equal($('headline').value,original)
  context()
  enter('headline','Manual edit')
  assert.throws(()=>apply('{"headline":"Too late"}'),/changed/)
  assert.equal($('headline').value,'Manual edit')
})

test('pattern assistant validates the entire proposal before changing a palette or motif',t=>{
  const {w,$,visit}=open(t,'pattern',true)
  const {context,apply}=w.settingsApi
  const initial=JSON.parse(context().text)
  assert.throws(()=>apply('{"motif":"steps","tiles":19}'),/pattern/)
  assert.throws(()=>apply('{"motif":"steps","colors":["red"]}'),/colors/)
  assert.throws(()=>apply('{"seed":-1}'),/pattern/)
  assert.equal($('motif').value,initial.motif)
  apply('{"motif":"steps","tiles":4,"seed":0}')
  assert.equal($('tiles').value,'4')
  assert.equal($('motif').value,'steps')
  context()
  visit('poster')
  assert.throws(()=>apply('{"format":"wide"}'),/changed/)
})

test('adjust assistant excludes image metadata, validates integer ranges and invalidates on source replacement',async t=>{
  const {w,$}=open(t,'adjust',true)
  w.Image=class{width=800;height=600;naturalWidth=800;naturalHeight=600;async decode(){}}
  await w.app.openFile({name:'private.png',type:'image/png'})
  const {context,apply}=w.settingsApi
  assert.deepEqual(JSON.parse(context().text),{brightness:0,contrast:0,saturation:0,warmth:0})
  for(const value of ['12',101,-101,12.5])assert.throws(()=>apply(JSON.stringify({brightness:value})),/integers/)
  apply('{"brightness":-30,"warmth":12}')
  assert.equal($('brightness').value,'-30')
  $('undo-settings').click()
  assert.equal($('brightness').value,'0')
  context()
  $('replace').click()
  assert.throws(()=>apply('{"brightness":12}'),/changed/)
})

test('crop assistant checks the region against the full source and refuses stale pointer or manual changes',t=>{
  const {w,$,enter}=open(t,'crop',true)
  const {context,apply}=w.settingsApi
  const original=context()
  assert.match(original.label,/1600 × 1200/)
  for(const data of [{x:-1},{w:0},{h:1201},{y:1100,h:101},{x:1.25}])assert.throws(()=>apply(JSON.stringify(data)),/crop/)
  apply('{"x":100,"y":200,"w":600,"h":400}')
  assert.equal($('dimensions').textContent,'600 × 400 px')
  $('undo-settings').click()
  assert.equal(context().text,original.text)
  enter('w',700)
  assert.throws(()=>apply('{"w":900}'),/changed/)
})
