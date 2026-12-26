import {readFileSync,writeFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {migrateSites} from '../projects/scene/server/sites.mjs'
import {migrate} from '../projects/scene/server/company-store.mjs'

const path=new URL('../projects/scene/COMPANY-SQLITE.md',import.meta.url)
const original=readFileSync(path,'utf8')
const block=/<!-- begin schema -->[\s\S]*?<!-- end schema -->/g
if(original.match(block)?.length!==1) throw Error('Expected one generated schema block.')
function structure(label,run){
  const db=new DatabaseSync(':memory:')
  try {
    run(db)
    const version=db.prepare('PRAGMA user_version').get().user_version
    const ddl=db.prepare(`SELECT sql FROM sqlite_schema
      WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'
      ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END,name`).all()
    return ['### '+label+' schema version '+version,'','```sql',...ddl.map(row=>row.sql+';'),'```']
  } finally {db.close()}
}
const generated=['<!-- begin schema -->',...structure('Company',migrate),'',
  ...structure('Active Sites',migrateSites),'<!-- end schema -->'].join('\n')
const updated=original.replace(block,()=>generated)
if(process.argv.includes('--check')) {
  if(original!==updated) throw Error('Company schema changed. Run pnpm company:schema and review the Markdown.')
} else if(original!==updated) writeFileSync(path,updated)
