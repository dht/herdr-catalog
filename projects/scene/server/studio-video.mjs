// One confirmed Ark submission per local receipt. Polls never submit new jobs.
import {randomUUID} from 'node:crypto'
import {closeSync,constants,fstatSync,linkSync,lstatSync,mkdirSync,openSync,readFileSync,
  readdirSync,renameSync,unlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {parseEnv} from 'node:util'
import {RequestError} from './local.mjs'

const regions={
  byteplus:['ark.ap-southeast.bytepluses.com','dreamina'],
  volcengine:['ark.cn-beijing.volces.com','doubao'],
}
const valid=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{16,80}$/.test(id)
const taskId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(id)
const stat=file=>lstatSync(file,{throwIfNoEntry:false})
const privateFile=info=>info?.isFile()&&info.uid===process.getuid()&&!(info.mode&0o077)
const write=(file,value)=>writeFileSync(file,value,{flag:'wx',mode:0o600,flush:true})
const scratch=root=>join(root,'..','scratchpad')

function key(root) {
  let token=process.env.BYTEDANCE_API_KEY?.trim()
  if(!token)try{
    const file=join(scratch(root),'.env')
    if(privateFile(stat(file))){
      const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW)
      try{
        if(privateFile(fstatSync(fd)))token=parseEnv(readFileSync(fd,'utf8')).BYTEDANCE_API_KEY?.trim()
      }finally{closeSync(fd)}
    }
  }catch{}
  if(!token)throw new RequestError(503,'Set up the Ark key on the server before using Seedance.')
  return token
}

function folders(root,create=false) {
  const out=join(scratch(root),'visual-outputs'),folder=join(out,'private')
  for(const path of [out,folder]){
    if(create&&!stat(path))mkdirSync(path,{mode:0o700})
    const info=stat(path)
    if(!info?.isDirectory()||info.uid!==process.getuid()||(info.mode&0o022))return
  }
  return {out,folder}
}

function receipt({out,folder},id){
  const name='seedance-'+id,filename=name+'.mp4'
  return {id,filename,clip:join(out,filename),file:join(folder,name+'.json')}
}

function read({file}) {
  if(!privateFile(stat(file)))return
  try{
    const data=JSON.parse(readFileSync(file,'utf8'))
    if(Object.hasOwn(regions,data.region)&&Number.isSafeInteger(data.created))return data
  }catch{}
}

function update({file},data){
  const temp=file+'.'+randomUUID()
  write(temp,JSON.stringify(data))
  renameSync(temp,file)
}

export function videoFile(root,id){
  if(!valid(id))return
  const dirs=folders(root)
  if(!dirs)return
  const job=receipt(dirs,id)
  if(taskId(read(job)?.task)&&privateFile(stat(job.clip)))return job.clip
}

function summary(job,data) {
  const saved=taskId(data.task)&&privateFile(stat(job.clip))
  return {id:job.id,region:data.region,created:data.created,
    status:saved?'saved':!taskId(data.task)?'unknown':data.failed?'failed':'queued',
    filename:saved?job.filename:undefined}
}

async function save(job,url){
  const target=new URL(url)
  if(target.protocol!=='https:'||target.username||target.password||target.port)throw Error()
  // The signed storage request must never carry the Ark credential.
  const response=await fetch(target,{redirect:'error',signal:AbortSignal.timeout(60000)})
  if(!response.ok)throw Error()
  const chunks=[]
  let bytes=0
  for await(const chunk of response.body){
    bytes+=chunk.length
    if(bytes>32*1024*1024)throw Error()
    chunks.push(chunk)
  }
  const mp4=Buffer.concat(chunks)
  if(mp4.toString('ascii',4,8)!=='ftyp'||!mp4.includes('moov')||!mp4.includes('vide')||
      mp4.includes('soun')||!mp4.includes('mdat'))throw Error()
  const temp=job.file+'.'+randomUUID()
  write(temp,mp4)
  try{linkSync(temp,job.clip)}finally{unlinkSync(temp)}
}

async function ark(region,token,task,prompt) {
  const [host,family]=regions[region]
  const api='https://'+host+'/api/v3/contents/generations/tasks'
  const response=await fetch(task?api+'/'+task:api,{
    method:task?'GET':'POST',redirect:'error',signal:AbortSignal.timeout(25000),
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:task?undefined:JSON.stringify({
      model:family+'-seedance-2-6-flash-261215',duration:4,resolution:'480p',ratio:'16:9',generate_audio:false,
      content:[{type:'text',text:prompt}],
    }),
  })
  if(!response.ok)throw Error()
  return response.json()
}

export async function video(root,body) {
  const {action,id,region,prompt,confirmed}=body
  if(action==='recover'){
    const dirs=folders(root)
    if(!dirs)return {items:[]}
    const items=[]
    for(const name of readdirSync(dirs.folder)){
      const match=/^seedance-([a-zA-Z0-9_-]{16,80})\.json$/.exec(name)
      if(!match)continue
      const job=receipt(dirs,match[1]),data=read(job)
      if(data)items.push(summary(job,data))
    }
    return {items:items.sort((a,b)=>b.created-a.created)}
  }
  if(!valid(id)||!['submit','status'].includes(action))throw new RequestError(400,'Invalid video request.')
  if(action==='submit'){
    if(confirmed!==true)throw new RequestError(409,'Confirm the paid request first.')
    if(typeof region!=='string'||!Object.hasOwn(regions,region)||typeof prompt!=='string'||!prompt.trim()||prompt.length>2000)
      throw new RequestError(400,'Check the region and prompt.')
    const token=key(root)
    const dirs=folders(root,true)
    if(!dirs)throw new RequestError(503,'Check local video output permissions.')
    const job=receipt(dirs,id)
    if(stat(job.file)||stat(job.clip))throw new RequestError(409,'Check the existing request in Recent clips.')
    const data={created:Date.now(),region}
    // Reserve the receipt before the chargeable POST. An ambiguous reply may still mean a charge.
    write(job.file,JSON.stringify(data))
    try{
      const {id:task}=await ark(region,token,null,prompt.trim())
      if(!taskId(task))throw Error()
      update(job,{...data,task})
      return summary(job,{...data,task})
    }catch{return summary(job,data)}
  }
  const dirs=folders(root),job=dirs&&receipt(dirs,id),data=job&&read(job)
  if(!data)throw new RequestError(404,'Video receipt unavailable.')
  const current=summary(job,data)
  if(current.status!=='queued')return current
  const token=key(root)
  try{
    const result=await ark(data.region,token,data.task)
    if(result.status==='succeeded')await save(job,result.content.video_url)
    else if(['queued','running'].includes(result.status))return {...current,status:result.status}
    else if(['failed','cancelled','expired'].includes(result.status)){
      data.failed=true
      update(job,data)
    }else throw Error()
    return summary(job,data)
  }catch{throw new RequestError(502,'Could not refresh this clip. Check again from Recent clips.')}
}
