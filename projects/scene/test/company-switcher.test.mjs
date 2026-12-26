import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { companyPanel, companySwitcher } from '../src/companySwitcher.ts'

const panel=query=>companyPanel(new URLSearchParams(query))

test('Company defaults to the city and only accepts its four overview routes',()=>{
  for(const query of ['', 'view=company','view=company&panel=studio','view=company&panel=__proto__']){
    assert.equal(panel(query),'company')
  }
  for(const query of ['view=graph','view=spatial','view=scenes','view=gantt','view=studio','view=company&controls=1',
    'view=company&engine=unity','view=company&engine=godot&panel=gantt']){
    assert.equal(panel(query),undefined)
  }
})

test('every Company panel exposes four named links in this tab and a canonical city URL',()=>{
  const dom=new JSDOM()
  try {
    const urls=['?view=company','?view=company&panel=gantt','?view=company&panel=graph','?view=company&panel=spatial']
    for(const [i,active] of ['company','gantt','graph','spatial'].entries()){
      assert.equal(panel(urls[i]),active)
      const nav=companySwitcher(dom.window.document,active)
      assert.equal(nav.getAttribute('aria-label'),'Company views')
      assert.equal(nav.textContent,'')
      assert.deepEqual([...nav.querySelectorAll('a')].map(link=>link.title),['Active Sites','Gantt','Work graph','Spatial graph'])
      for(const link of nav.querySelectorAll('a')) assert.equal(link.title,link.getAttribute('aria-label'))
      assert.deepEqual([...nav.querySelectorAll('a')].map(link=>link.getAttribute('href')),urls)
      assert.equal(nav.querySelectorAll('[aria-current=page]').length,1)
      assert.equal(nav.querySelector('[aria-current=page]').getAttribute('href'),urls[i])
      assert.equal(nav.querySelectorAll('a[aria-label][title]:not([target]) svg[aria-hidden=true]').length,4)
    }
  } finally {dom.window.close()}
})

test('Work tree is a WebKit Command Center panel with the city still the default',()=>{
  const query=new URLSearchParams('view=company&panel=tree')
  assert.equal(companyPanel(query,'5173'),'company')
  assert.equal(companyPanel(new URLSearchParams(),'5186'),'company')
  assert.equal(companyPanel(query,'5186'),'tree')
  assert.equal(companyPanel(new URLSearchParams('view=tree'),'5186'),undefined)
  assert.equal(companyPanel(new URLSearchParams('view=company&panel=tree&controls=1'),'5186'),undefined)
  const dom=new JSDOM('',{url:'http://127.0.0.1:5186/'})
  try{
    const nav=companySwitcher(dom.window.document,'tree')
    assert.deepEqual([...nav.querySelectorAll('a')].map(link=>link.title),['Active Sites','Work tree','Gantt','Work graph','Spatial graph'])
    assert.equal(nav.querySelector('[aria-current=page]').getAttribute('href'),'?view=company&panel=tree')
    assert.equal(nav.querySelector('a').getAttribute('href'),'?view=company')
  }finally{dom.window.close()}
})
