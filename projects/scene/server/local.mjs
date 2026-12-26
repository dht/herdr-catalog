const loopback = new Set(['::1', '127.0.0.1', '::ffff:127.0.0.1'])
const hosts = ['localhost', '127.0.0.1', '[::1]']

export function localRequest(req, port = 5173) {
  const { headers, socket, method } = req
  if (!loopback.has(socket.remoteAddress) || !hosts.some(host => headers.host === host + ':' + port)) return false
  if (headers['sec-fetch-site'] && headers['sec-fetch-site'] !== 'same-origin') return false
  const origin = 'http://' + headers.host
  if (headers.origin !== undefined) return headers.origin === origin
  // Browsers usually omit Origin on same-origin GETs. Require proof of provenance.
  return method === 'GET' && (headers['sec-fetch-site'] === 'same-origin' ||
    headers.referer?.startsWith(origin + '/') === true)
}

export function respond(res, code, data) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
  })
  res.end(JSON.stringify(data))
}

const maxBody = 24 * 1024

export class RequestError extends Error {
  constructor(code, message) { super(message); this.code = code }
}

export async function parse(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json')
    throw new RequestError(415, 'Use a JSON request.')
  const chunks = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > maxBody) throw new RequestError(413, 'Request too large.')
    chunks.push(chunk)
  }
  let value
  try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch {}
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new RequestError(400, 'Invalid JSON object.')
  return value
}
