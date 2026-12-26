import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setupAction } from '../shared/mods/clay-library/setup.js'

const row=(id,status='configured')=>({id,name:'untrusted',status,oauth:true,server:id})
const providers=['codex','omp','claude']
const services=['slack','atlassian','gmail','google-calendar','whatsapp']

test('an unavailable provider opens only its official installation guide',()=>{
  const hosts={codex:'developers.openai.com',omp:'github.com',claude:'code.claude.com'}
  for(const provider of providers){
    const action=setupAction(provider,row('slack'),false)
    assert.equal(new URL(action.url).hostname,hosts[provider])
    assert.equal(action.argv,undefined)
    assert.equal(action.copy,undefined)
  }
})

test('only the verified and registered OAuth pair can request sign-in',()=>{
  for(const id of ['atlassian','slack']){
    for(const status of ['configured','needs_auth']){
      const service=row(id,status)
      assert.deepEqual(setupAction('codex',service,true).argv,['codex','mcp','login',id])
      assert.equal(setupAction('omp',{...service,server:undefined},true).copy,'/mcp reauth '+id)
      assert.equal(setupAction('claude',service,true).copy,'/mcp')
    }
    for(const patch of [{oauth:false},{oauth:'true'},{server:undefined},{server:'--help'},
      {server:'slack\natlassian'},{server:id==='slack'?'atlassian':'slack'},
      {status:'missing'},{status:'unknown'},{status:'connected'}]){
      assert.equal(setupAction('codex',{...row(id),...patch},true).argv,undefined)
    }
  }
})

test('Google accounts use the right app directory and WhatsApp uses Meta',()=>{
  for(const id of ['gmail','google-calendar']){
    assert.equal(setupAction('codex',row(id),true).url,'https://chatgpt.com/apps/')
    assert.match(setupAction('omp',row(id),true).hint,/read-only chatgpt bridge/)
    assert.equal(setupAction('claude',row(id),true).url,'https://claude.ai/customize/connectors')
  }
  for(const provider of providers){
    const action=setupAction(provider,row('whatsapp'),true)
    assert.equal(action.url,'https://developers.facebook.com/apps/')
  }
})

test('unknown input and verified connections cannot initiate setup or supply action text',()=>{
  for(const provider of providers){
    for(const id of services){
      for(const status of ['missing','configured','unknown','needs_auth','connected']){
        const action=setupAction(provider,{...row(id,status),url:'https://untrusted.invalid',argv:['untrusted'],copy:'untrusted'},true)
        assert.ok(action.label && action.hint)
        assert.doesNotMatch(JSON.stringify(action),/untrusted/)
        assert.equal([action.url,action.argv,action.copy].filter(Boolean).length,status==='connected'?0:1)
        if(action.url) assert.equal(new URL(action.url).protocol,'https:')
        if(action.argv) assert.ok(provider==='codex'&&['slack','atlassian'].includes(id))
      }
    }
  }
  for(const args of [['__proto__',row('slack'),true],['omp',row('constructor'),true],
    ['codex',row('slack','bad'),true],['codex',row('slack'),'true'],['codex',null,true]]){
    assert.deepEqual(Object.keys(setupAction(...args)),['label','hint'])
  }
})
