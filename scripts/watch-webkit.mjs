// Keep real files in WebKit's watched tree. macOS may miss edits outside a symlink.
import { readdirSync, lstatSync, accessSync, constants } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'

const catalog = fileURLToPath(new URL('../', import.meta.url))

// Poll metadata only. FSEvents can miss editor replacements and may be unavailable.
function signature(root) {
  const paths = [join(root, 'layouts/clay/webkit.json')]
  for (const base of ['webkit/mods','shared/mods']) {
    const folder = join(root, base)
    for (const mod of readdirSync(folder, {withFileTypes:true})) {
      if (!mod.isDirectory() || !/^(clay|local)-/.test(mod.name)) continue
      for (const name of readdirSync(join(folder,mod.name))) {
        if (!name.startsWith('.') && !name.startsWith('test_') && name !== 'jsconfig.json' &&
            /\.(js|json|svg|png|html|py)$/.test(name)) paths.push(join(folder,mod.name,name))
      }
    }
  }
  for (const source of ['projects/scene/src','projects/scene/server','packages/company-three/src','packages/company-three/src/atoms','packages/company-three/src/molecules']) {
    const folder = join(root, source)
    if (!lstatSync(folder,{throwIfNoEntry:false})?.isDirectory()) continue
    for (const name of readdirSync(folder)) {
      if (!name.startsWith('.') && /\.(js|mjs|ts|tsx|css|json|py)$/.test(name)) paths.push(join(folder,name))
    }
  }
  return paths.sort().map(path=>{
    const st = lstatSync(path,{throwIfNoEntry:false})
    return [path, st?.ino, st?.size, st?.mtimeMs, st?.ctimeMs].join('|')
  }).join('\n')
}

export function watchWebKit(root, apply, delay = 550) {
  let last = signature(root)
  let pending
  apply()
  const timer = setInterval(()=>{
    try {
      const current = signature(root)
      if (current === last) { pending = undefined; return }
      // Wait for two matching samples to avoid copying half of an editor save.
      if (current !== pending) { pending = current; return }
      apply()
      last = current
      pending = undefined
    } catch (error) {
      if (error.code !== 'ENOENT') {
        clearInterval(timer)
        console.error('WebKit watcher stopped:', error.message)
        process.exitCode = 1
      }
    }
  }, delay)
  return () => clearInterval(timer)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const profile = join(homedir(), '.local/share/herdr-webkit-lab')
  try {
    accessSync(profile, constants.W_OK)
    accessSync(join(profile,'app/mods'), constants.W_OK)
    const sync = () => {
      const run = spawnSync('/usr/bin/python3', ['-IB', join(catalog, 'projects/herdr-tabs/native/webkit_profile.py'), '--apply'],
        {stdio:'inherit', cwd:catalog})
      if (run.error) throw run.error
      if (run.status !== 0) console.error('WebKit update paused. Resolve the reported issue and save again.')
    }
    const stop = watchWebKit(catalog, sync)
    console.log('Watching WebKit mods and layout. Press Control-C to stop.')
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
  } catch (error) {
    console.error('Could not start live WebKit updates:', error.message)
    process.exitCode = 1
  }
}
