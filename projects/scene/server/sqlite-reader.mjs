import {lstatSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {localRequest,RequestError,respond} from './local.mjs'

const path='/api/company/sqlite'
const invalid=()=>{throw new RequestError(400,'Invalid table or page selection.')}
const unavailable=()=>{throw new RequestError(404,'Table unavailable.')}

const integer=value=>Number.isSafeInteger(value) && value>=0
const worker=value=>/^w([0-9]|[1-4][0-9])$/.test(value)
const slug=value=>/^[a-z][a-z0-9-]{0,55}$/.test(value) &&
  !/^(sk-|session-|token-)|[a-z0-9]{24}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-/.test(value)
// Only public board titles are eligible. Drop path-, credential- and
// identifier-shaped values even if they were mistakenly entered as titles.
const title=value=>value.length<=100 && !/[\x00-\x1f\\@]|\/\S|[A-Za-z0-9_-]{24}/.test(value) &&
  !/\b(?:session|token|password|secret|api[_ -]?key|bearer)\s*[:= ]\s*\S/i.test(value)
const day=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)
const oneOf=(...values)=>value=>values.includes(value)
const status=oneOf('open','active','blocked','done')
const kind=oneOf('import','recover','init','size','assign','move','team','start','stop','finish')

// Both SQL identifiers and available files come exclusively from these lists.
// Exclude private notes, JSON payloads, command IDs, sessions and PA text and leases.
const company={id:'company',title:'Company',file:['company','company.sqlite'],tables:{
  events:{revision:integer,at_ms:integer,kind},
  jobs:{start_revision:integer,last_revision:integer,worker,project:slug,ticket:slug,
    status:oneOf('working','stopping','cancelled','failed','done','interrupted')},
  results:{worker,start_revision:integer},
}}
const stores=[
  {id:'sites',title:'Active Sites',file:['company','sites.sqlite'],tables:{
    sites:{slot:integer,id:slug,title,created:day},
    milestones:{site:slug,ordinal:integer,title,status,effort:slug},
    site_tickets:{id:slug,effort:slug,status},
  }},
  company,
  {id:'settings',title:'Settings',file:['clay-settings.sqlite'],tables:{
    settings:{id:integer,revision:integer},
  }},
]

const webkitStores=[...stores,{id:'pa',title:'PA queue',file:['pa-queue.sqlite'],tables:{
  messages:{number:integer,status:oneOf('queued','claimed','played','dismissed'),
    created:integer,claimed:integer,played:integer,dismissed:integer,attempts:integer},
}}]

function describe(db,name,fields){
  // Ignore views, virtual tables, generated columns and unexpected types.
  if(!db.prepare("SELECT 1 FROM pragma_table_list WHERE schema='main' AND type='table' AND strict=1 AND name=?").get(name))return
  const info=db.prepare('SELECT name,type,pk,"notnull" AS required FROM pragma_table_xinfo(?) WHERE hidden=0').all(name)
  const columns=[]
  for(const [field,check] of Object.entries(fields)){
    const entry=info.find(item=>item.name===field)
    if(!entry || entry.type!==(check===integer?'INTEGER':'TEXT'))return
    columns.push({name:field,type:entry.type,primaryKey:!!entry.pk,notNull:!!entry.required || !!entry.pk})
  }
  if(!columns.some(c=>c.primaryKey))return
  const {count}=db.prepare(`SELECT count(*) AS count FROM main."${name}"`).get()
  return {columns,count}
}

function inspect(db,store,query){
  const entries=Object.entries(store.tables)
  if(!query){
    const tables=[]
    for(const [name,fields] of entries){
      const meta=describe(db,name,fields)
      if(meta)tables.push({name,count:meta.count})
    }
    return {id:store.id,title:store.title,tables}
  }
  const {table,offset,limit}=query
  if(!integer(offset) || offset>1_000_000 || !integer(limit) || limit<1 || limit>100)invalid()
  const entry=entries.find(([name])=>name===table)
  if(!entry)unavailable()
  const [name,fields]=entry
  const meta=describe(db,name,fields)
  if(!meta)unavailable()
  const {columns,count}=meta
  const keys=columns.filter(c=>c.primaryKey).map(c=>'r.'+c.name)
  const names=Object.keys(fields)
  const projection=names.map(field=>fields[field]===integer?field:
    `CASE WHEN length(CAST(${field} AS BLOB))<=400 THEN ${field} END AS ${field}`)
  const rows=db.prepare(`SELECT ${projection.join(',')} FROM main."${name}" AS r
    ORDER BY ${keys.join(',')} LIMIT ? OFFSET ?`).all(limit,offset)
  return {columns,total:count,rows:rows.map(row=>names.map(field=>{
    const value=row[field]
    return value!=null && fields[field](value)?value:null
  }))}
}

// Company holds an exclusive WAL lock. Reuse its owner synchronously, exposing
// only this fixed projection and never handing callers a database or SQL handle.
export function inspectCompany(db,query){
  return inspect(db,company,query)
}

function read(root,store,query,inspectRoster){
  if(store===company && inspectRoster)return inspectRoster(query)
  let file=join(root,'private')
  for(const part of store.file){
    const dir=lstatSync(file)
    if(!dir.isDirectory() || dir.uid!==process.getuid() || dir.mode&0o022)unavailable()
    file=join(file,part)
  }
  const stat=lstatSync(file)
  if(!stat.isFile() || stat.nlink!==1 || stat.uid!==process.getuid() || stat.mode&0o077)unavailable()
  const db=new DatabaseSync(file,{readOnly:true,allowExtension:false})
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN')
    return inspect(db,store,query)
  } finally {db.close()}
}

function lookup(root,url,inspectRoster,allowed){
  if(!url || url.length>512 || url.includes('#') || (url!==path && !url.startsWith(path+'?')))invalid()
  const params=new URLSearchParams(url.slice(path.length))
  if(!params.size){
    const available=[]
    for(const store of allowed){
      try {
        const metadata=read(root,store,null,inspectRoster)
        if(metadata?.tables.length)available.push(metadata)
      } catch { /* One missing or unreadable store must not hide the others. */ }
    }
    return {stores:available}
  }
  for(const key of params.keys()){
    if(!['store','table','limit','offset'].includes(key) || params.getAll(key).length!==1)invalid()
  }
  const offset=params.get('offset')??'0',limit=params.get('limit')??'50'
  if(!params.get('store') || !params.get('table') || !/^(0|[1-9]\d{0,6})$/.test(offset) ||
    !/^[1-9]\d{0,2}$/.test(limit))invalid()
  const store=allowed.find(item=>item.id===params.get('store'))
  if(!store || !Object.hasOwn(store.tables,params.get('table')))unavailable()
  return read(root,store,{table:params.get('table'),offset:Number(offset),limit:Number(limit)},inspectRoster)??unavailable()
}

export function sqliteRequest(root,req,res,port,inspectRoster){
  if(!localRequest(req,port) || req.headers['x-clay-company']!=='1')
    return respond(res,403,{error:'Use the local Company page.'})
  if(req.method!=='GET')return respond(res,405,{error:'Use GET.'})
  try {
    return respond(res,200,lookup(root,req.url,inspectRoster,port===5186?webkitStores:stores))
  } catch(error){
    if(error instanceof RequestError)return respond(res,error.code,{error:error.message})
    return respond(res,503,{error:'Table unavailable.'})
  }
}
