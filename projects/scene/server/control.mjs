import { lstatSync, mkdirSync, unlinkSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, relative } from 'node:path'

// Each Vite server owns its own workers. Company can also run without Orbit.
const companies = new WeakMap()
export function registerCompany(server, api) {
  companies.set(server, api)
}

export function sceneWorkers(server, orbit) {
  return {
    busy: () => orbit.busy() || Boolean(companies.get(server)?.busy()),
    close() {
      orbit.close()
      companies.get(server)?.close()
    },
  }
}

// Only the Vite instance that acquired the fixed port exposes a control socket.
// Keep shutdown off HTTP and never signal a process identified by port or PID.
export function sceneControl(server, orbit, port=5173) {
  const workers = sceneWorkers(server, orbit)
  const http = server.httpServer
  http.once('listening', () => {
    if (http.address()?.port !== port || process.platform === 'win32') return
    const dir = relative(process.cwd(), join(server.config.root, port===5186?'node_modules/.clay-company':'node_modules/.clay-scenes'))
    const path = join(dir, 'control.sock')
    const warn = () => server.config.logger.warn('Clay Scenes control socket unavailable.')
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      const info = lstatSync(dir)
      if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077)) return warn()
      // A hard exit can leave a stale socket. Never replace a file or symlink.
      if (lstatSync(path, { throwIfNoEntry: false })?.isSocket()) unlinkSync(path)
    } catch { return warn() }
    const control = createServer(socket => {
      socket.on('error', () => socket.destroy())
      socket.setTimeout(1000, () => socket.destroy())
      socket.setEncoding('utf8')
      socket.once('data', command => {
        if (command === '?') return socket.end(workers.busy() ? 'busy' : 'running')
        if (command !== '!') return socket.destroy()
        if (workers.busy()) return socket.end('busy')
        // Reject new launches before yielding to any in-flight Orbit requests.
        workers.close()
        socket.end('stopping')
        void server.close()
      })
    })
    control.on('error', warn)
    control.listen(path)
    http.once('close', () => control.close())
  })
}
