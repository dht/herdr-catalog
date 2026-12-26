import { lstatSync, mkdirSync, readFileSync, realpathSync, symlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)))
const home = process.env.HERDR_APP_HOME && resolve(process.env.HERDR_APP_HOME)
const stat = path => lstatSync(path, { throwIfNoEntry: false })
const usage = 'Usage: node scripts/install.mjs [layout] [--dry-run]'

function checkName(value) {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9_-]*$/.test(value))
    throw Error('Expected a lowercase catalog name. ' + usage)
  return value
}

function source(path, type = 'file') {
  const absolute = join(root, path)
  const info = stat(absolute)
  if (!(type === 'dir' ? info?.isDirectory() : info?.isFile()) ||
      !realpathSync(absolute).startsWith(root + sep))
    throw Error('Missing or unsafe catalog ' + type + ': ' + path)
  return absolute
}

function plan(layout) {
  const folder = 'layouts/' + checkName(layout)
  const manifest = JSON.parse(readFileSync(source(folder + '/manifest.json'), 'utf8'))
  const { mods, themes, clayData = false } = manifest
  if (![mods, themes].every(items => Array.isArray(items) && items.length === new Set(items).size) ||
      typeof clayData !== 'boolean') throw Error('Invalid layout manifest: ' + folder)
  const links = [[source(folder + '/layout.json'), 'layouts/' + layout + '.json', 'file']]
  for (const mod of mods) {
    const path = 'mods/' + checkName(mod)
    source('shared/' + path + '/mod.json')
    source('shared/' + path + '/main.js')
    links.push([source('shared/' + path, 'dir'), path, 'dir'])
  }
  for (const theme of themes) {
    const path = 'themes/' + checkName(theme) + '.json'
    links.push([source('shared/' + path), path, 'file'])
  }
  if (clayData) {
    source('herdr/data/state.json')
    source('herdr/data/state.schema.json')
    links.push([source('herdr/data', 'dir'), 'clay-data', 'dir'])
  }

  // Preflight the entire selection. Never replace existing links or redirect
  // writes through a symlink at layouts/, mods/ or themes/.
  return links.map(([from, path, type]) => {
    const to = join(home, path)
    const parent = stat(dirname(to))
    if (parent && !parent.isDirectory()) throw Error('Expected a directory: ' + dirname(to))
    const current = stat(to)
    if (current) {
      let same = false
      if (current.isSymbolicLink()) {
        try { same = realpathSync(to) === from }
        catch (error) { if (error.code !== 'ENOENT') throw error }
      }
      if (!same) throw Error('Already in use: ' + to + '. Choose a separate HERDR_APP_HOME.')
    }
    return { from, to, type, current }
  })
}

function main() {
  const { positionals, values } = parseArgs({
    options: { 'dry-run': { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
    allowPositionals: true
  })
  if (values.help) return console.log(usage)
  if (positionals.length > 1) throw Error(usage)
  // The generic link installer is only for explicitly isolated layout fixtures.
  if (!home || [join(homedir(), '.config/herdr-app'), join(homedir(), '.local/share/herdr-webkit-lab/app')]
    .some(path => path === home || (stat(path) && stat(home) && realpathSync(path) === realpathSync(home))))
    throw Error('Use pnpm clay for WebKit. Generic layout tests require an isolated HERDR_APP_HOME.')
  const links = plan(positionals[0] ?? 'clay')
  for (const { from, to, type, current } of links) {
    if (current) {
      console.log('Already linked', to)
      continue
    }
    if (!values['dry-run']) {
      mkdirSync(dirname(to), { recursive: true })
      symlinkSync(from, to, type)
    }
    console.log(values['dry-run'] ? 'Would link' : 'Linked', to, '->', from)
  }
}

try { main() }
catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
