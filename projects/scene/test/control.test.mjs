import test from 'node:test'
import assert from 'node:assert/strict'
import { registerCompany, sceneWorkers } from '../server/control.mjs'

test('scene shutdown checks both worker pools on this Vite server only', () => {
  const server = {}, stopped = []
  let orbitBusy = false, companyBusy = true
  const orbit = { busy: () => orbitBusy, close: () => stopped.push('orbit') }
  const workers = sceneWorkers(server, orbit)
  assert.equal(workers.busy(), false)
  registerCompany(server, { busy: () => companyBusy, close: () => stopped.push('company') })
  assert.equal(workers.busy(), true)
  assert.equal(sceneWorkers({}, orbit).busy(), false)
  companyBusy = false
  orbitBusy = true
  assert.equal(workers.busy(), true)
  orbitBusy = false
  assert.equal(workers.busy(), false)
  workers.close()
  assert.deepEqual(stopped, ['orbit', 'company'])
})
