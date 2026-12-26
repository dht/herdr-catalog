import { lstatSync, mkdirSync, unlinkSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, relative } from 'node:path'

// The callback closes the exact Company instance attached to this server.
export function controlCommand(command, workers) {
  if (command !== '?' && command !== '!') return
  if (workers.busy()) return 'busy'
  if (command === '?') return 'running'
  // Reject new launches before yielding to any in-flight requests.
  workers.close()
  return 'stopping'
}

// Only the Vite instance that acquired the fixed port exposes a control socket.
// Keep shutdown off HTTP and never signal a process identified by port or PID.
export function sceneControl(server, workers, port) {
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
        const status = controlCommand(command, workers)
        if (!status) return socket.destroy()
        socket.end(status)
        if (status === 'stopping') void server.close()
      })
    })
    control.on('error', warn)
    control.listen(path)
    http.once('close', () => control.close())
  })
}
