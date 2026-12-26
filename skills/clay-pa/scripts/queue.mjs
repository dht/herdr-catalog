import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
import {enqueue} from '../../../projects/scene/server/pa-queue.mjs'

const root=fileURLToPath(new URL('../../../',import.meta.url))
try {
  const text=readFileSync(0,'utf8').replace(/\r?\n$/,'')
  console.log(JSON.stringify(enqueue(root,text)))
} catch {
  console.error('Could not queue a public announcement. Check the line format, queue capacity and private store.')
  process.exitCode=1
}
