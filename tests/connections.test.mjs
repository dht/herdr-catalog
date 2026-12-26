import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setupAction } from '../shared/mods/clay-library/setup.js'

const source=readFileSync(new URL('../shared/mods/clay-library/connections.js',import.meta.url),'utf8')
  .replace(/^import .*$/gm,'').replace('export class Connections','return class Connections')

function element(){
  const props={}, children=[]
  const node=new Proxy({props,children},{get(object,key){
    if(key in object)return object[key]
    if(key==='child')return child=>{children.push(child);return node}
    if(key==='when')return (enabled,fn)=>enabled?fn(node):node
    return (...args)=>{props[key]=args;return node}
  }})
  return node
}
const walk=node=>[node,...(node.children??[]).flatMap(walk)]
const theme={working:'#09f',muted:'#aaa',done:'#0f0',blocked:'#ff0',border:'#888'}
const fixture=(verified=false)=>({providers:['codex','claude','omp'].map(id=>({
  id,available:true,services:[
    {id:'gmail',name:'Gmail',status:verified?'connected':'configured'},
    {id:'google-calendar',name:'Google Calendar',status:'unknown'},
    {id:'whatsapp',name:'WhatsApp',status:'missing'},
    {id:'slack',name:'Slack',status:'needs_auth',server:'slack',oauth:true},
    {id:'atlassian',name:'Atlassian',status:'configured',server:'atlassian',oauth:true},
  ],
}))})

// Run the real panel with a simulated GPUI tree. No child process, URL or clipboard access.
async function mount({prefs=new Map(),checking=false,inventory=fixture}={}){
  const commands=[],actions=[],tasks=[],timers=[]
  const space={id:'work',name:'Work',active:true}
  const host={
    setupAction,div:element,h_flex:element,v_flex:element,svg:path=>element().path(path),
    spaces:()=>[space],appHome:()=>'/profile',checking:()=>checking,
    localStorage:{getItem:key=>prefs.get(key)??null,setItem:(key,value)=>prefs.set(key,value)},
    exec:async (binary,args)=>{
      commands.push([binary,...args])
      const data=inventory(args.includes('--verify'))
      if(!data)return {code:1,stdout:''}
      if(args.includes('--providers'))data.providers=data.providers.filter(p=>args.at(-1).split(',').includes(p.id))
      return {code:0,stdout:JSON.stringify(data)}
    },
    run:(...args)=>actions.push(args),
  }
  const cx={
    spawn(task){tasks.push(task(this))},timer:{every:(ms,cb)=>timers.push({ms,cb})},notify(){},
    open_url:url=>actions.push(['url',url]),write_to_clipboard:value=>actions.push(['clipboard',value]),
  }
  const Connections=Function(...Object.keys(host),source)(...Object.values(host))
  const panel=new Connections()
  const render=()=>walk(panel.render(theme))
  const get=id=>render().find(n=>n.props?.id?.[0]==='mcp-'+id)
  const click=id=>get(id).props.on_click[0]({},cx)
  const flush=async()=>{while(tasks.length)await Promise.all(tasks.splice(0))}
  panel.init(cx)
  render()
  await flush()
  return {render,get,click,space,prefs,commands,actions,flush,cx,timers}
}

test('aligned client rows replace the switcher and share a single footer',async()=>{
  const {get,click,render}=await mount({inventory:()=>{
    const data=fixture()
    data.providers[2].services=data.providers[2].services.filter(s=>s.id!=='slack').reverse()
    return data
  }})
  assert.ok(!render().includes('MCP connections'))
  assert.equal(get('provider-codex'),undefined)
  assert.equal(get('row-claude'),undefined)
  const header=get('columns').children.slice(1)
  assert.deepEqual(header.map(c=>c.children[0]),['📱','📅','✉️','💬','🔷'])
  assert.deepEqual(header.map(c=>c.props.accessibility_label[0]),['WhatsApp','Google Calendar','Gmail','Slack','Atlassian'])
  assert.ok(header.every(c=>c.props.accessibility_label[0]===c.props.tooltip[0]))
  for(const id of ['codex','omp']){
    const cells=get('row-'+id).children
    assert.equal(cells[0].children[0].props.path[0],id==='codex'?'mods/clay-library/codex.svg':'icons/omp.svg')
    assert.equal(cells.length,6)
    assert.ok(cells.slice(1).every(c=>c.children.length===1 && c.children[0].props.size[0]===9))
    assert.ok(cells.slice(1).every(c=>!c.children[0].props.path))
    assert.equal(cells[0].props.on_click,undefined)
    assert.ok(cells.slice(1).every(c=>c.props.flex_1 && c.props.min_w[0]===0))
  }
  assert.match(get('service-omp-slack').props.tooltip[0],/Oh My Pi · Slack · Not set up/)
  const footer=get('connections').children.at(-1)
  assert.deepEqual(footer.children.slice(1).map(n=>n.props.id[0]),['mcp-verify','mcp-settings'])
  assert.deepEqual(get('verify').children[0].props.path,['mods/clay-library/refresh.svg'])
  assert.deepEqual(get('settings').children[0].props.path,['mods/clay-library/settings.svg'])
  click('settings')
  assert.equal(get('row-codex'),undefined)
  assert.equal(get('verify'),undefined)
  assert.deepEqual(get('provider-claude').props.aria_selected,[false])
  click('provider-claude')
  click('settings')
  assert.ok(get('row-codex') && get('row-omp') && get('row-claude'))
  assert.deepEqual(get('client-claude').children[0].props.path,['icons/claude.svg'])
})

test('workspace settings keep one client enabled and preserve previous preferences',async()=>{
  const {get,click,space,prefs,render,actions}=await mount()
  click('settings')
  click('provider-codex')
  click('provider-omp')
  assert.ok(render().includes('Keep at least one provider'))
  click('settings')
  assert.ok(get('row-omp'))
  assert.equal(get('row-codex'),undefined)
  assert.deepEqual([...prefs.values()].map(v=>JSON.parse(v)),[{enabled:['omp']}])
  space.id='other'
  assert.ok(get('row-codex') && get('row-omp'))
  space.id='work'
  assert.equal(get('row-codex'),undefined)
  assert.ok((await mount({prefs})).get('row-omp'))
  prefs.set('clay.connections.v1.work',JSON.stringify({enabled:['claude','codex'],current:'claude'}))
  const legacy=await mount({prefs})
  assert.ok(legacy.get('row-codex') && legacy.get('row-claude'))
  assert.equal(legacy.get('row-omp'),undefined)
  assert.deepEqual(actions,[])
})

test('the local panel hides all service and provider actions in remote or inactive spaces',async()=>{
  const {space,render,actions}=await mount()
  space.machine='remote'
  for(const active of [true,false]){
    space.active=active
    const nodes=render()
    assert.ok(nodes.includes('Connections require a local space'))
    assert.ok(!nodes.some(n=>n.props?.on_click||n.props?.path))
  }
  assert.deepEqual(actions,[])
  assert.deepEqual((await mount({checking:true})).commands,[])
})

test('only a click can open a sign-in tab, copy client commands or open official setup pages',async()=>{
  const {get,click,cx,actions,commands,render}=await mount()
  const slack=get('service-codex-slack')
  assert.deepEqual(slack.children[0].props.bg,[theme.blocked])
  slack.props.on_hover[0](true,cx)
  assert.ok(render().includes('Codex · Slack · Sign in'))
  slack.props.on_hover[0](false,cx)
  assert.deepEqual(actions,[])
  click('service-codex-slack')
  click('service-codex-whatsapp')
  click('service-codex-google-calendar')
  click('settings')
  click('provider-claude')
  click('settings')
  click('service-claude-slack')
  click('service-omp-atlassian')
  assert.deepEqual(actions,[
    ['tab.new',{name:'Connect Slack',argv:['codex','mcp','login','slack']}],
    ['url','https://developers.facebook.com/apps/'],
    ['url','https://chatgpt.com/apps/'],
    ['clipboard','/mcp'],
    ['clipboard','/mcp reauth atlassian'],
  ])
  assert.equal(commands.length,1)
})

test('verification is opt-in, checks only enabled providers and expires to local inventory',async t=>{
  let now=1000
  t.mock.method(Date,'now',()=>now)
  const {get,click,render,commands,actions,flush,timers,cx}=await mount()
  const local=['/usr/bin/python3','-I','-B','/profile/mods/clay-library/connections.py']
  assert.deepEqual(commands,[local])
  assert.match(get('service-codex-gmail').props.tooltip[0],/Configured · unverified/)
  assert.ok(render().includes('Refresh to verify access'))
  click('settings')
  click('provider-omp')
  click('settings')
  click('verify')
  click('verify')
  await flush()
  assert.deepEqual(commands,[local,[...local,'--verify','--providers','codex']])
  assert.ok(render().includes('1 of 5 verified'))
  assert.deepEqual(get('service-codex-gmail').children[0].props.bg,[theme.done])
  click('service-codex-gmail')
  assert.deepEqual(actions,[])
  assert.ok(render().includes('Codex · Gmail · Connected'))
  now+=300_001
  timers[0].cb(cx)
  await flush()
  assert.deepEqual(commands.at(-1),local)
  assert.equal(commands.length,3)
  assert.deepEqual(get('service-codex-gmail').children[0].props.bg,[theme.working])
  assert.ok(render().includes('Refresh to verify access'))
})

test('a failed probe clears connected badges and missing clients route to installation help',async()=>{
  let fail=false
  const {get,click,render,actions,flush}=await mount({inventory:verified=>{
    if(fail)return null
    const data=fixture(verified)
    data.providers[1].available=false
    data.providers[0].services.push({id:'../invalid',name:'Invalid',status:'connected'})
    return data
  }})
  assert.equal(get('service-codex-../invalid'),undefined)
  click('settings')
  click('provider-claude')
  click('settings')
  assert.match(get('service-claude-gmail').props.tooltip[0],/Claude CLI · Gmail · CLI unavailable/)
  assert.deepEqual(actions,[])
  click('service-claude-gmail')
  assert.deepEqual(actions,[['url','https://code.claude.com/docs/en/setup']])
  click('verify')
  await flush()
  assert.deepEqual(get('service-codex-gmail').children[0].props.bg,[theme.done])
  fail=true
  click('verify')
  await flush()
  assert.equal(get('service-codex-gmail').props.on_click,undefined)
  assert.ok(render().includes('Status unavailable · refresh to retry'))
})

test('checking a subset retains local setup options and drops old badges for excluded clients',async()=>{
  const {click,get,flush,space,actions}=await mount()
  click('verify')
  await flush()
  assert.deepEqual(get('service-omp-gmail').children[0].props.bg,[theme.done])
  click('settings')
  click('provider-omp')
  click('settings')
  click('verify')
  await flush()
  space.id='another'
  assert.match(get('service-omp-gmail').props.tooltip[0],/Configured · unverified/)
  assert.match(get('service-omp-slack').props.tooltip[0],/Copy command/)
  assert.deepEqual(actions,[])
})
