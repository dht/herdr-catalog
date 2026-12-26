import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { avatarFor } from '../shared/mods/clay-library/avatars.js'
import { parseCatalog } from '../shared/mods/clay-library/library.js'

const read = path => readFileSync(new URL('../shared/' + path, import.meta.url), 'utf8')
const catalog = parseCatalog(read('mods/clay-library/catalog.json'))

test('library portraits are unique, local, credited and stable across search and reorder', () => {
  const paths = catalog.map(avatarFor)
  assert.equal(new Set(paths).size, paths.length)
  for (const item of catalog) {
    const path = avatarFor(item)
    assert.match(path, new RegExp('^mods/clay-library/avatar-' + item.kind + '-[0-9]+[.]svg$'))
    const svg = read(path)
    assert.match(svg, /<dc:creator>/)
    assert.doesNotMatch(svg, /<script|<image|(?:href|src)="(?:https?:|file:|data:)/i)
  }
  assert.deepEqual([...catalog].reverse().map(avatarFor), paths.reverse())
})

test('custom templates reuse a bundled family portrait and cannot supply file paths', () => {
  for (const kind of ['role', 'experiment', 'workflow']) {
    const item = {kind, id:'custom-entry'}
    const path = avatarFor(item)
    assert.ok(catalog.filter(c => c.kind === kind).map(avatarFor).includes(path))
    assert.equal(avatarFor({...item, name:'Different label'}), path)
  }
  assert.match(avatarFor({kind:'../../',id:'../outside'}), /^mods\/clay-library\/avatar-role-\d+\.svg$/)
})
