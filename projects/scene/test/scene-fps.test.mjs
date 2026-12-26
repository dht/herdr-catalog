import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from 'three'
import { trackSceneFPS } from '../src/sceneFPS.ts'

test('scene FPS counts rendered frames in the past second and decays to zero while idle', () => {
  let now = 0
  const host = { performance: { now: () => now } }
  const scene = new Scene()
  const stop = trackSceneFPS(scene, host)
  assert.equal(host.__herdrGameFPS, 0)
  for (; now < 2000; now += 20) scene.onAfterRender()
  assert.equal(host.__herdrGameFPS, 49)
  scene.onAfterRender()
  assert.equal(host.__herdrGameFPS, 50)
  now += 500
  assert.equal(host.__herdrGameFPS, 25)
  now += 500
  assert.equal(host.__herdrGameFPS, 0)
  stop()
  assert.equal('__herdrGameFPS' in host, false)
})

test('canvas replacement retains the latest meter and restores prior render handlers', () => {
  const host = { performance: { now: () => 10 } }
  const first = new Scene(), second = new Scene()
  let calls = 0
  function render(renderer) {
    assert.equal(this, first)
    assert.equal(renderer, 'first')
    calls++
  }
  first.onAfterRender = render
  const stopFirst = trackSceneFPS(first, host)
  first.onAfterRender('first')
  assert.equal(calls, 1)
  const stopSecond = trackSceneFPS(second, host)
  stopFirst()
  assert.equal(first.onAfterRender, render)
  assert.equal(host.__herdrGameFPS, 0)
  second.onAfterRender()
  assert.equal(host.__herdrGameFPS, 1)
  stopSecond()
  assert.equal('__herdrGameFPS' in host, false)
})
