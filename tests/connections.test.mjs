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
const theme={surface:'#222',raised:'#333',foreground:'#eee',working:'#09f',muted:'#aaa',done:'#0f0',blocked:'#ff0',border:'#888'}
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
async function mount({prefs=new Map(),checking=false,inventory=fixture,catalog,zoom=1}={}){
  const commands=[],actions=[],tasks=[],timers=[],settings=[]
  const space={id:'work',name:'Work',active:true}
  const host={
    setupAction,div:element,h_flex:element,v_flex:element,svg:path=>element().path(path),
    spaces:()=>[space],settings:()=>({zoom}),appHome:()=>'/profile',home:()=>'/home',checking:()=>checking,
    localStorage:{getItem:key=>prefs.get(key)??null,setItem:(key,value)=>prefs.set(key,value),removeItem:key=>prefs.delete(key)},
    exec:async (binary,args)=>{
      if(args[0]==='/profile/clay-data/settings.mjs'){
        settings.push([binary,...args])
        if(!catalog) return {code:1,stdout:''}
        if(args[1]==='workspace'){
          if(Number(args[5])!==catalog.revision)return {code:3,stdout:''}
          catalog.revision++
          catalog.workspaces[args[2]]={providers:args[3].split(',')}
        }
        return {code:0,stdout:JSON.stringify(catalog)}
      }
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
  return {render,get,click,space,prefs,commands,actions,flush,cx,timers,settings}
}

test('full-width MCP matrix aligns service columns with provider rows under the toolbar',async()=>{
  const {get,click,render}=await mount({inventory:()=>{
    const data=fixture()
    data.providers[2].services=data.providers[2].services.filter(s=>s.id!=='slack').reverse()
    return data
  }})
  assert.deepEqual(render().filter(n=>n==='MCP'),['MCP'])
  assert.deepEqual(get('connections').children.map(n=>n.props.id[0]),['mcp-header','mcp-matrix'])
  assert.ok(get('header').children[0].props.flex_1)
  assert.deepEqual(get('header').children[1].props.id,['mcp-actions'])
  assert.deepEqual(get('actions').children.map(n=>n.props.id[0]),['mcp-verify','mcp-settings'])
  assert.deepEqual(get('verify').children[0].props.path,['mods/clay-library/refresh.svg'])
  assert.deepEqual(get('settings').children[0].props.path,['mods/clay-library/settings.svg'])
  assert.equal(get('provider-codex'),undefined)
  assert.equal(get('row-claude'),undefined)
  const grid=get('matrix')
  assert.ok(get('connections').props.w_full && grid.props.w_full)
  assert.deepEqual(grid.props.bg,[theme.surface])
  assert.deepEqual(grid.props.border,[1])
  assert.deepEqual(grid.props.border_color,[theme.border])
  assert.deepEqual(grid.children.map(r=>r.children.length),[8,8,8])
  for (const row of grid.children) {
    assert.ok(row.props.w_full)
    assert.deepEqual(row.props.h,[28])
    assert.ok(row.children.every(c=>c.props.flex_1 && c.props.min_w[0]===0))
    assert.ok(row.children.slice(1).every(c=>c.props.border_l[0]===1))
  }
  const header=get('columns').children.slice(1,6)
  assert.deepEqual(get('columns').props.bg,[theme.raised])
  assert.deepEqual(header.map(c=>c.children[0].props.path[0]),
    ['whatsapp','google-calendar','gmail','slack','atlassian'].map(key=>'mods/clay-library/'+key+'.svg'))
  assert.ok(header.every(c=>c.children[0].props.size[0]===16 && c.children[0].props.text_color[0]===theme.foreground))
  assert.deepEqual(header.map(c=>c.props.accessibility_label[0]),['WhatsApp','Google Calendar','Gmail','Slack','Atlassian'])
  assert.ok(header.every(c=>c.props.accessibility_label[0]===c.props.tooltip[0]))
  for(const id of ['codex','omp']){
    const row=get('row-'+id)
    assert.deepEqual(row.props.border_t,[1])
    const cells=row.children
    assert.equal(cells[0].children[0].props.path[0],'mods/clay-library/'+id+'.svg')
    assert.deepEqual(cells[0].props.bg,[theme.raised])
    assert.ok(cells.slice(1).every(c=>c.children.length===1 && c.children[0].props.size[0]===14))
    assert.ok(cells.slice(1).every(c=>!c.children[0].props.path))
    assert.equal(cells[0].props.on_click,undefined)
  }
  assert.match(get('service-omp-slack').props.tooltip[0],/Oh My Pi · Slack · Not set up/)
  click('settings')
  assert.equal(get('row-codex'),undefined)
  assert.ok(get('verify'))
  assert.deepEqual(get('provider-claude').props.aria_selected,[false])
  click('provider-claude')
  click('settings')
  assert.ok(get('row-codex') && get('row-omp') && get('row-claude'))
  assert.deepEqual(get('client-claude').children[0].props.path,['mods/clay-library/claude.svg'])
})

test('vacant MCP columns adapt to panel width and zoom without taking actions or counting as connections',async()=>{
  const {get,click,flush,cx,actions}=await mount({zoom:1.5})
  click('verify')
  await flush()
  for (const [width,extra] of [[280,2],[440,3],[258,1],[210,0],[280,2]]) {
    get('connections').props.on_size_change[0]({width:width*1.5},cx)
    for (const row of get('matrix').children) {
      assert.equal(row.children.length,6+extra)
      for (const slot of row.children.slice(6)) {
        assert.ok(slot.children[0].props.border_dashed)
        assert.deepEqual(slot.children[0].props.border_color,[theme.muted])
        assert.match(slot.props.tooltip[0],/No service assigned/)
        assert.deepEqual(slot.props.tooltip,slot.props.accessibility_label)
        assert.equal(slot.props.on_click,undefined)
        assert.equal(slot.props.cursor_pointer,undefined)
      }
    }
    assert.ok(get('service-codex-atlassian'))
    assert.match(get('verify').props.tooltip[0],/2 of 10 verified/)
  }
  assert.deepEqual(actions,[])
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
  assert.equal(slack.children[0].props.bg,undefined)
  assert.deepEqual(slack.children[0].props.border_color,['#90949f'])
  assert.match(slack.props.tooltip[0],/Codex · Slack · Sign in/)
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
  assert.ok(get('verify').props.tooltip[0].includes('Refresh to verify access'))
  click('settings')
  click('provider-omp')
  click('settings')
  click('verify')
  click('verify')
  await flush()
  assert.deepEqual(commands,[local,[...local,'--verify','--providers','codex']])
  assert.ok(get('verify').props.tooltip[0].includes('1 of 5 verified'))
  assert.deepEqual(get('service-codex-gmail').children[0].props.bg,[theme.done])
  click('service-codex-gmail')
  assert.deepEqual(actions,[])
  assert.ok(render().includes('Codex · Gmail · Connected'))
  now+=300_001
  timers[0].cb(cx)
  await flush()
  assert.deepEqual(commands.at(-1),local)
  assert.equal(commands.length,3)
  assert.equal(get('service-codex-gmail').children[0].props.bg,undefined)
  assert.deepEqual(get('service-codex-gmail').children[0].props.border_color,['#90949f'])
  assert.ok(get('verify').props.tooltip[0].includes('Refresh to verify access'))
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
  assert.ok(get('verify').props.tooltip[0].includes('Status unavailable · refresh to retry'))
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

test('local provider choices migrate once and subsequent writes use the latest SQLite revision',async()=>{
  const catalog={revision:7,providers:['claude'],workspaces:{}}
  const prefs=new Map([['clay.connections.v1.work','{"enabled":["omp"]}']])
  const {get,click,settings,flush,space}=await mount({catalog,prefs})
  assert.equal(settings[0][0],'/home/.local/share/fnm/aliases/default/bin/node')
  assert.deepEqual(settings[1].slice(2),['workspace','work','omp','--revision','7'])
  assert.deepEqual(catalog.workspaces.work.providers,['omp'])
  assert.equal(prefs.size,0)
  click('settings')
  click('provider-codex')
  click('provider-claude')
  click('settings')
  await flush()
  assert.deepEqual(catalog.workspaces.work.providers,['omp','codex','claude'])
  assert.equal(catalog.revision,10)
  space.id='fresh'
  assert.ok(get('row-claude'))
  assert.equal(get('row-codex'),undefined)
})

test('clearing a SQLite override restores defaults without reviving a stale preference',async()=>{
  const catalog={revision:7,providers:['claude'],workspaces:{work:{providers:['codex']}}}
  const prefs=new Map([['clay.connections.v1.work','{"enabled":["omp"]}']])
  const {get,settings,flush,timers,cx}=await mount({catalog,prefs})
  assert.ok(get('row-codex'))
  assert.equal(prefs.size,0)
  delete catalog.workspaces.work
  catalog.revision++
  timers[0].cb(cx)
  await flush()
  assert.ok(get('row-claude'))
  assert.equal(get('row-omp'),undefined)
  assert.equal(settings.some(args=>args.includes('workspace')),false)
})

test('stale workspace choice reloads SQLite without overwriting a concurrent edit',async()=>{
  const catalog={revision:1,providers:['omp'],workspaces:{work:{providers:['codex']}}}
  const {get,click,render,flush}=await mount({catalog})
  catalog.revision++
  catalog.workspaces.work.providers=['claude']
  click('settings')
  click('provider-omp')
  click('settings')
  await flush()
  assert.deepEqual(catalog.workspaces.work.providers,['claude'])
  assert.ok(get('row-claude'))
  assert.equal(get('row-codex'),undefined)
  assert.ok(render().includes('Settings changed elsewhere · choose again'))
})
