import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {widgets} from '../../../webkit/mods/clay-library/widgets.js'
import {avatarFor} from '../../../webkit/mods/clay-library/avatars.js'

const pages = new Map([
  ['write-post','post'], ['create-image','image'], ['edit-image','image'],
  ['sound-design','audio'], ['voice-design','audio'], ['create-video','video'],
  ['character-sheet','character'],
])

// The recovery page must still work when Vite cannot import the scene graph.
// Use the sidebar's static catalog only, with no session token or external assets.
export function studioGallery(root) {
  const items = widgets.map(app => ({
    name:app.name, title:app.gridTitle,
    avatar:readFileSync(join(root,'webkit',avatarFor(app)),'base64'),
    flavors:app.flavors.map(f => ({name:f.name,url:'/studio/'+pages.get(app.id)+'#'+f.id})),
  }))
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>App Library · Clay</title>
<style>
:root{color-scheme:light dark;font:14px -apple-system,system-ui,sans-serif;--line:color-mix(in srgb,currentColor 15%,transparent);--accent:light-dark(#5939b2,#c4aaff)}
body{margin:0}main{max-width:520px;margin:5vh auto;padding:12px}
header,footer,article div{display:flex;align-items:center;justify-content:space-between}
header{margin-bottom:12px}h1{font-size:20px;margin:0}header a{color:var(--accent);font-size:13px}
section{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
article{border:1px solid var(--line);border-radius:12px;min-width:0;padding:4px;text-align:center}
article:hover,article:focus-within{border-color:var(--accent)}
article a{display:grid;justify-items:center;gap:3px;padding:4px 0;color:inherit;text-decoration:none;font-weight:600}
img{border-radius:12px;width:48px;height:48px}span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12px}
button{border:none;border-radius:6px;color:var(--accent);font-size:18px;background:transparent;cursor:pointer;padding:0 6px}
button:hover{background:var(--line)}footer{margin-top:12px;opacity:.7;font-size:12px}
@media(max-width:370px){section{grid-template-columns:repeat(2,minmax(0,1fr))}}
</style>
<main><header><h1>App Library</h1><a href="/?view=company">Command Center</a></header>
<section aria-label="Apps"></section><footer>Scroll over an app or use the arrows to change its flavor.</footer></main>
<script>(${renderGrid})(${JSON.stringify(items).replaceAll('<','\\u003c')})</script></html>`
}

function renderGrid(items) {
  const grid=document.querySelector('section')
  for(const item of items) {
    const card=document.createElement('article')
    card.innerHTML='<a><img alt=""><strong></strong></a><div><button>‹</button><span aria-live="polite"></span><button>›</button></div>'
    const link=card.querySelector('a')
    card.querySelector('img').src='data:image/png;base64,'+item.avatar
    card.querySelector('strong').textContent=item.title
    let index=0, last=-Infinity, delta=0
    function change(by) {
      index=(index+by+item.flavors.length)%item.flavors.length
      const flavor=item.flavors[index]
      link.href=flavor.url
      link.title=item.name+' · '+flavor.name
      link.setAttribute('aria-label',link.title)
      card.querySelector('span').textContent=flavor.name
    }
    card.querySelectorAll('button').forEach((button,i)=>{
      button.setAttribute('aria-label',(i?'Next':'Previous')+' flavor for '+item.name)
      button.onclick=()=>change(i?1:-1)
    })
    card.addEventListener('wheel',event=>{
      if(event.ctrlKey||event.metaKey||!event.deltaY)return
      event.preventDefault()
      if(event.timeStamp-last<220)return
      delta+=event.deltaY*(event.deltaMode?40:1)
      if(Math.abs(delta)<28)return
      change(Math.sign(delta))
      last=event.timeStamp
      delta=0
    },{passive:false})
    change(0)
    grid.append(card)
  }
}
