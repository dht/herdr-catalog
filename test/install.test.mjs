import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync,
  readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'herdr catalog '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'fake home')
  const put = (path, text = '{}') => {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
  }
  const script = join(root, 'scripts/install.mjs')
  mkdirSync(dirname(script))
  copyFileSync(new URL('../scripts/install.mjs', import.meta.url), script)
  const manifestFile = new URL('../layouts/clay/manifest.json', import.meta.url)
  const manifest = JSON.parse(readFileSync(manifestFile))
  put(join(root, 'layouts/clay/manifest.json'), JSON.stringify(manifest))
  put(join(root, 'layouts/clay/layout.json'))
  for (const mod of manifest.mods)
    for (const file of ['main.js', 'mod.json']) put(join(root, 'shared/mods', mod, file))
  for (const theme of manifest.themes) put(join(root, 'shared/themes', theme + '.json'))
  put(join(root, 'herdr/data/state.schema.json'))
  put(join(root, 'herdr/data/state.json'))
  const run = (...args) => spawnSync(process.execPath, [script, ...args],
    { cwd: tmpdir(), encoding: 'utf8', env: { HOME: root, HERDR_APP_HOME: home } })
  return { root, home, put, run }
}

test('dry run and an incomplete catalog leave the target absent', t => {
  const { root, home, run } = fixture(t)
  const dry = run('clay', '--dry-run')
  assert.equal(dry.status, 0, dry.stderr)
  assert.match(dry.stdout, /Would link/)
  assert.equal(existsSync(home), false)
  rmSync(join(root, 'herdr/data/state.json'))
  assert.equal(run().status, 1)
  assert.equal(existsSync(home), false)
})

test('repeat installation reuses shared assets, preserves keys and supports another layout', t => {
  const { root, home, put, run } = fixture(t)
  put(join(home, 'keys.json'), 'preserve')
  assert.equal(run().status, 0)
  const repeat = run('clay')
  assert.equal(repeat.status, 0, repeat.stderr)
  const {mods,themes} = JSON.parse(readFileSync(join(root, 'layouts/clay/manifest.json'), 'utf8'))
  assert.ok(mods.includes('clay-library'))
  assert.equal(repeat.stdout.trim().split('\n').filter(line => line.startsWith('Already linked')).length, mods.length + themes.length + 2)
  assert.equal(readFileSync(join(home, 'keys.json'), 'utf8'), 'preserve')
  put(join(root, 'layouts/other/layout.json'))
  put(join(root, 'layouts/other/manifest.json'), JSON.stringify({ mods: ['clay-tabs'], themes: ['dark-2026'] }))
  assert.equal(run('other').status, 0)
  for (const [dest, source] of [['layouts/clay.json', 'layouts/clay/layout.json'],
    ['layouts/other.json', 'layouts/other/layout.json'], ['mods/clay-tabs', 'shared/mods/clay-tabs'],
    ['themes/dark-2026.json', 'shared/themes/dark-2026.json'], ['clay-data', 'herdr/data']])
    assert.equal(realpathSync(join(home, dest)), realpathSync(join(root, source)))
})

test('a late conflicting file or broken link blocks the entire import', t => {
  const { home, put, run } = fixture(t)
  const conflict = join(home, 'clay-data')
  put(conflict, 'original')
  assert.equal(run().status, 1)
  assert.equal(readFileSync(conflict, 'utf8'), 'original')
  assert.equal(existsSync(join(home, 'layouts')), false)
  rmSync(conflict)
  symlinkSync('missing', conflict)
  assert.equal(run().status, 1)
  assert.equal(readlinkSync(conflict), 'missing')
  assert.equal(existsSync(join(home, 'layouts')), false)
})

test('rejects path traversal and redirected target folders', t => {
  const { root, home, put, run } = fixture(t)
  assert.equal(run('../clay').status, 1)
  mkdirSync(home)
  symlinkSync(root, join(home, 'mods'), 'dir')
  assert.equal(run().status, 1)
  assert.equal(existsSync(join(home, 'layouts')), false)
  put(join(root, 'layouts/clay/manifest.json'), JSON.stringify({ mods: ['../other'], themes: [] }))
  assert.match(run().stderr, /catalog name/)
})
