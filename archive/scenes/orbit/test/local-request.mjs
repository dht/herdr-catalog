import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'

const origin = 'http://localhost:5173'

export function request(handle, {url = '/api/orbit', body, token, method = body ? 'POST' : 'GET', headers, ip='127.0.0.1'} = {}) {
  return new Promise((resolve,reject) => {
    const socket = new Socket()
    Object.defineProperty(socket,'remoteAddress',{value:ip})
    const req = new IncomingMessage(socket)
    req.method = method
    req.url = url
    req.headers = { host:'localhost:5173', 'sec-fetch-site':'same-origin', ...(url === '/api/orbit' ? {'x-clay-orbit':'1'} : {'x-clay-read':'1'}),
      ...(method === 'POST' ? {origin,'content-type':'application/json','x-clay-token':token} : {}), ...headers }
    if (body) req.push(Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)))
    req.push(null)
    const res = new ServerResponse(req)
    res.end = text => {
      try { resolve({code:res.statusCode, ...JSON.parse(text)}) } catch (err) { reject(err) }
      socket.destroy()
      return res
    }
    handle(req,res,err => reject(err || Error('Missing middleware')))
  })
}
