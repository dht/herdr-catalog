import {closeSync,constants,fstatSync,openSync,readFileSync,renameSync,unlinkSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {readSettings,settingsDirectory,updateSettings} from '../projects/scene/server/settings.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const usage='Use pnpm settings get | dump | apply | set FIELD VALUE --revision N | workspace ID PROVIDERS --revision N'

function exportFile(data) {
  const path=join(settingsDirectory(root),'clay-settings.json')
  const temp=path+'.'+randomUUID()+'.tmp'
  writeFileSync(temp,JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600})
  try {renameSync(temp,path)} catch(error) {unlinkSync(temp);throw error}
}

function applyFile() {
  const path=join(settingsDirectory(root),'clay-settings.json')
  const fd=openSync(path,constants.O_RDONLY|constants.O_NONBLOCK|constants.O_NOFOLLOW)
  try {
    const file=fstatSync(fd)
    if (!file.isFile() || file.nlink!==1 || file.uid!==process.getuid() || file.mode&0o077 || file.size>128*1024)
      throw Error('Unsafe settings file.')
    const {revision,...patch}=JSON.parse(readFileSync(fd,'utf8'))
    return updateSettings(root,patch,revision)
  } finally {closeSync(fd)}
}

function main([action='get',field,value,flag,revision,...extra]) {
  if (action==='get' && field===undefined) return readSettings(root)
  if (action==='dump' && field===undefined) {
    const state=readSettings(root)
    exportFile(state)
    return {revision:state.revision,file:'private/clay-settings.json'}
  }
  if (action==='apply' && field===undefined) return applyFile()
  if (extra.length || flag!=='--revision' || !/^(0|[1-9]\d*)$/.test(revision)) return
  let patch
  if (action==='workspace')
    patch={workspaces:{[field]:value==='inherit'?null:{providers:value.split(',')}}}
  else if (action==='set') {
    if (field==='providers') patch={providers:value.split(',')}
    else if (['pa.voice','pa.voiceId'].includes(field)) patch={pa:{[field.slice(3)]:value}}
    else if (['pa.volume','pa.minSeconds','pa.maxSeconds'].includes(field) && value.trim()!=='')
      patch={pa:{[field.slice(3)]:Number(value)}}
  }
  if (patch) return updateSettings(root,patch,Number(revision))
}

try {
  const result=main(process.argv.slice(2))
  if (result) console.log(JSON.stringify(result))
  else {console.error(usage);process.exitCode=2}
} catch(error) {
  // Never echo raw JSON, argument values or OS errors from private configuration.
  if (error.code==='SETTINGS_CONFLICT') {console.error(error.message);process.exitCode=3}
  else {
    console.error(error.code==='SETTINGS_INVALID'?error.message:'Check private settings, file permissions and JSON syntax.')
    process.exitCode=1
  }
}
