import {test} from 'node:test'
import assert from 'node:assert/strict'
import Ajv from 'ajv'
import schema from '../../../herdr/data/inbox/request.schema.json' with {type:'json'}
import {flowReducer, initialFlow, metrics, options, flowApi} from '../src/archive/flowModel.ts'

const choose = choice => ({type:'choose',choice})
const confirm = choice => ({type:'confirm',choice})
const edit = {type:'edit'}, review = {type:'review'}, reset = {type:'reset'}

test('each Atlas branch has its own reversible outcome after explicit review', () => {
  assert.equal(metrics.length, 3)
  assert.equal(new Set(Object.values(options).map(o=>o.outcome)).size, 3)
  for (const [choice, exposure] of [['hold',0],['pilot',10],['launch',100]]) {
    assert.equal(options[choice].exposure, exposure)
    assert.ok(options[choice].next.length > 0)
    const draft = flowReducer(initialFlow, choose(choice))
    const reviewed = flowReducer(draft, review)
    const confirmed = flowReducer(reviewed, confirm(choice))
    assert.deepEqual(draft, {stage:'select',choice,record:initialFlow.record})
    assert.deepEqual(reviewed, {stage:'review',choice,record:initialFlow.record})
    assert.equal(confirmed.stage,'confirmed')
    assert.equal(confirmed.choice,choice)
    assert.equal(confirmed.record.answer,options[choice].title)
    assert.equal(confirmed.record.status,'resolved')
    for (const action of [edit, choose('pilot'), confirm(choice), review])
      assert.equal(flowReducer(confirmed,action),confirmed)
    for (const state of [draft,reviewed,confirmed])
      assert.deepEqual(flowReducer(state,reset),initialFlow)
  }
})

test('no direct confirmations, inherited keys, silent choice changes or stale approvals', () => {
  for (const action of [choose('__proto__'), choose('constructor'), choose('unknown'), review, edit, confirm('hold')])
    assert.equal(flowReducer(initialFlow,action),initialFlow)
  const first = flowReducer(initialFlow,choose('launch'))
  assert.equal(flowReducer(first,confirm('launch')),first)
  const reviewed = flowReducer(first,review)
  assert.equal(flowReducer(reviewed,choose('pilot')),reviewed)
  const edited = flowReducer(reviewed,edit)
  assert.deepEqual(edited,first)
  const changed = flowReducer(flowReducer(edited,choose('pilot')),review)
  assert.equal(flowReducer(changed,confirm('launch')),changed)
  assert.equal(flowReducer(changed,confirm('pilot')).record.answer,'Pilot')
})

test('the demo uses the Inbox request schema and rejects invalid or replayed responses', () => {
  const pending=flowApi.read()
  const {id,revision,status,createdAt,...request}=pending
  const validate=new Ajv().compile(schema)
  assert.ok(validate(request),JSON.stringify(validate.errors))
  assert.ok(Number.isFinite(Date.parse(createdAt)))
  assert.equal(status,'pending')
  const accepted={id,revision,answer:'Pilot'}
  for(const invalid of [{id:'another'}, {revision:'old'}, {answer:'Approve'}, {answer:'Launch '}])
    assert.equal(flowApi.confirm(pending,{...accepted,...invalid}),null)
  const resolved=flowApi.confirm(pending,accepted)
  assert.equal(resolved.answer,'Pilot')
  assert.equal(flowApi.confirm(resolved,accepted),null)
  assert.deepEqual(flowApi.read(),pending)
  assert.equal(initialFlow.record.answer,undefined)
})
