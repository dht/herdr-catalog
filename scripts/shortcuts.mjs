import { copyFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

const home = process.env.HERDR_APP_HOME || join(homedir(), '.config/herdr-app')
const path = join(home, 'keys.json')
const keys = JSON.parse(readFileSync(path, 'utf8'))
const bindings = JSON.parse(readFileSync(new URL('../layouts/clay/shortcuts.json', import.meta.url), 'utf8'))
const scope = keys['layout:clay'] ??= {}
const changed = Object.keys(bindings).filter(k => !isDeepStrictEqual(scope[k], bindings[k]))

if (changed.length) {
  const backup = path + '.before-scratchpad-' + Date.now()
  copyFileSync(path, backup)
  console.log('Backup', backup)
  Object.assign(scope, bindings)
  const temp = path + '.' + process.pid + '.tmp'
  writeFileSync(temp, JSON.stringify(keys, null, 2) + '\n', {flag: 'wx', mode: 0o600})
  renameSync(temp, path)
  console.log('Updated', changed.join(', '))
} else console.log('Shortcuts already installed')
