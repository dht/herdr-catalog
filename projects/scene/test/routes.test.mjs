import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))

// Exercise Vite's HTTP middleware without binding a port or changing the live server.
function request(server, url) {
  return new Promise((resolve, reject) => {
    const req = new IncomingMessage(new Socket())
    req.url = url
    req.method = 'GET'
    req.headers.host = 'localhost:5173'
    req.headers.accept = url.startsWith('/src/') ? '*/*' : 'text/html'
    const res = new ServerResponse(req)
    let text = ''
    res.write = chunk => { text += chunk; return true }
    res.end = chunk => {
      if (chunk) text += chunk
      if (res.statusCode !== 200) reject(Error(url + ' returned ' + res.statusCode + ' ' + text.slice(0,300)))
      else resolve(text)
      return res
    }
    server.middlewares(req, res, err => reject(err || Error('No response for ' + url)))
  })
}

test('the dev server serves every scene, source module and shared data import', {timeout: 20000}, async t => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'clay-vite-'))
  t.after(() => rm(cacheDir,{recursive:true,force:true}))
  const server = await createServer({
    root, cacheDir, logLevel: 'error',
    server: {middlewareMode:true, ws:false, hmr:false, watch:null, preTransformRequests:false},
    optimizeDeps:{ noDiscovery:true, include:[] }
  })
  t.after(() => server.close())
  for (const path of ['/', '/?view=balance', '/?view=company', '/?view=sqlite', '/?view=inbox', '/?view=openui', '/?view=graph', '/?view=scenes', '/?view=flow', '/?view=studio', '/?view=effects', '/?view=spatial', '/?view=gantt', '/?view=orbit']) {
    assert.match(await request(server, path), /src\/entry\.tsx/)
  }
  const entry = await request(server, '/src/entry.tsx')
  assert.doesNotMatch(entry,/archive\/|Inbox\.tsx|OpenUIDemo\.tsx|Manhattan|Effects\.tsx|DecisionFlow|Orbit\.tsx/)
  for (const module of ['versions/balance-v1/main', 'Company', 'Graph', 'SpatialGraph', 'Gallery', 'AgentStudio', 'Gantt']) {
    assert.ok(entry.includes('/src/' + module + '.tsx'), 'Missing scene import for ' + module)
  }
  for (const file of await readdir(join(root, 'src'))) {
    if (!/\.(tsx?|css)$/.test(file)) continue
    const module = await request(server,'/src/'+file)
    assert.ok(module.length, file)
    if (file === 'Gantt.tsx') {
      const shared = module.match(/["'](\/[^"']*?shared\/mods\/clay-board\/schedule.js[^"']*)["']/)?.[1]
      assert.ok(shared)
      assert.match(await request(server,shared), /function schedule/)
    }
    if (file === 'useOverview.tsx') {
      const path = module.match(/["'](\/[^"']*?herdr\/data\/state.example.json[^"']*)["']/)?.[1]
      assert.ok(path)
      assert.match(await request(server,path), /tickets/)
    }
  }
})

test('Vite clients render Company and Gantt themes, weekly navigation, charts and replies', { timeout: 30000 }, async () => {
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const { stdout } = await promisify(execFile)(process.execPath, [
    '--experimental-vm-modules', join(root, 'test/decisions-browser.mjs'),
  ], { timeout: 25000 })
  assert.match(stdout, /company assignment OK/)
  assert.match(stdout, /company announcement toggle OK/)
  assert.match(stdout, /openui client OK/)
  assert.match(stdout, /gallery client OK/)
  assert.match(stdout, /graph canvas OK/)
  assert.match(stdout, /spatial canvas OK/)
  assert.match(stdout, /flow client OK/)
  assert.match(stdout, /studio client OK/)
  assert.match(stdout, /inbox client OK/)
  assert.match(stdout, /gantt client OK/)
})
