import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { avatarFor } from '../webkit/mods/clay-library/avatars.js'
import { parseCatalog, search } from '../shared/mods/clay-library/library.js'
import { chooseFlavor, purposes } from '../webkit/mods/clay-library/purposes.js'

const load = base => parseCatalog(readFileSync(new URL(`../${base}/mods/clay-library/catalog.json`, import.meta.url), 'utf8'))
const catalog = load('webkit')
const cards = purposes(catalog)

test('WebKit preserves the original templates and groups every brief exactly once', () => {
  for (const item of load('shared')) assert.deepEqual(catalog.find(t => t.id === item.id), item)
  const all = cards.flatMap(card => card.flavors)
  assert.deepEqual(all.map(t => t.id).sort(), catalog.map(t => t.id).sort())
  assert.equal(new Set(cards.map(avatarFor)).size, cards.length)
  assert.deepEqual(purposes([...catalog].reverse()), cards)
  for (const card of cards) {
    assert.equal(card.id, card.flavors[0].id)
    assert.ok(card.flavors.length >= 2, card.name)
    assert.equal(new Set(card.flavors.map(t => t.brief)).size, card.flavors.length)
    assert.equal(new Set(card.flavors.map(t => t.name)).size, card.flavors.length)
    for (const flavor of card.flavors) {
      assert.equal(flavor.kind, card.kind)
      assert.equal(chooseFlavor(card, flavor.id), flavor)
      for (const tag of [flavor.name, ...flavor.tags]) assert.ok(card.tags.includes(tag))
      assert.ok(search(cards, flavor.name, card.kind).includes(card), flavor.name)
    }
  }
})

test('method names lead to the same purpose and selection stays inside the card', () => {
  const implementation = search(cards, 'Superpowers')[0]
  assert.equal(implementation.name, 'Implement')
  assert.equal(search(cards, 'Devin')[0], implementation)
  assert.equal(search(cards, 'direct implementation')[0], implementation)
  assert.equal(chooseFlavor(implementation, 'devin-style').name, 'Devin-style')
  assert.equal(chooseFlavor(implementation, 'direct').name, 'Direct implementation')
  assert.equal(chooseFlavor(implementation).name, 'Superpowers')
  assert.equal(chooseFlavor(implementation, 'grill-with-docs'), implementation.flavors[0])
  const scope = search(cards, 'grill with docs')[0]
  assert.equal(scope.name, 'Define scope')
  assert.equal(search(cards, 'examples first')[0], scope)
})

test('catalog edits retain custom cards and fall back when the preferred flavor disappears', () => {
  const custom = {...catalog[0], id: 'custom-template', name: 'Custom task'}
  const secondary = catalog.find(t => t.id === 'examples-first')
  const [scope, extra] = purposes([custom, secondary])
  assert.equal(scope.id, secondary.id)
  assert.equal(chooseFlavor(scope, 'grill-with-docs'), secondary)
  assert.deepEqual(extra.flavors, [custom])
  assert.equal(chooseFlavor(extra, secondary.id), custom)
  assert.deepEqual(purposes([]), [])
})
