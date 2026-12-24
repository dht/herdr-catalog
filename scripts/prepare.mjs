import { constants, copyFileSync, lstatSync } from 'node:fs'
const data = new URL('../herdr/data/', import.meta.url)
const target = new URL('state.json', data)
if (lstatSync(data).isSymbolicLink() || lstatSync(new URL('../herdr/', import.meta.url)).isSymbolicLink())
  throw Error('Expected real data directories')
try {
  copyFileSync(new URL('state.example.json', data), target, constants.COPYFILE_EXCL)
  console.log('Initialized the local example board.')
} catch (error) {
  if (error.code !== 'EEXIST' || !lstatSync(target).isFile()) throw error
  console.log('Kept the existing local board.')
}
