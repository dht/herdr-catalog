import {createReadStream, existsSync, lstatSync} from 'node:fs'
import {extname, join} from 'node:path'

const types = {'.wasm':'application/wasm', '.js':'text/javascript', '.html':'text/html',
  '.css':'text/css', '.json':'application/json', '.png':'image/png', '.svg':'image/svg+xml',
  '.ico':'image/x-icon', '.webp':'image/webp', '.data':'application/octet-stream', '.pck':'application/octet-stream'}

export function engines(root) {
  const dir = (engine, build) => join(root, 'projects', 'company-' + engine, build)
  const has = (engine, build) => existsSync(join(dir(engine,build),'index.html'))
  const available = () => ({
    godot: has('godot','web') ? 'web' : null,
    unity: has('unity','web') ? 'web' : has('unity','smoke') ? 'smoke' : null,
  })
  function handle(req,res,next) {
    if (!req.url.startsWith('/engines/')) return next()
    const [, , engine, ...parts] = req.url.split('?')[0].split('/')
    const missing = () => { res.statusCode = 404; res.end('Missing engine asset') }
    if (!['GET','HEAD'].includes(req.method) || !['godot','unity'].includes(engine) ||
      !parts.length || parts.some(p => !/^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(p))) return missing()
    const build = available()[engine]
    if (!build) return missing()
    let path = dir(engine,build)
    try {
      if (lstatSync(path).isSymbolicLink()) return missing()
      for (const part of parts) {
        path = join(path,part)
        if (lstatSync(path).isSymbolicLink()) return missing()
      }
      const stat = lstatSync(path)
      const mime = types[extname(path)]
      if (!mime || !stat.isFile()) return missing()
      res.writeHead(200, {'Content-Type':mime, 'Content-Length':stat.size, 'X-Frame-Options':'SAMEORIGIN',
        'Content-Security-Policy':"frame-ancestors 'self'", 'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
      if (req.method === 'HEAD') return res.end()
      createReadStream(path).on('error', () => res.destroy()).pipe(res)
    } catch { missing() }
  }
  return {handle,available}
}
