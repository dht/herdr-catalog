import {fileURLToPath} from 'node:url'
import {createSite, readSites, updateMilestone} from '../projects/scene/server/sites.mjs'

const root=fileURLToPath(new URL('..',import.meta.url))
const [action,id,title,...args]=process.argv.slice(2)
function run(){
  if(action==='create')return createSite(root,id,title,args)
  if(action==='status' && args.length===1)return updateMilestone(root,id,Number(title),args[0])
  if(action==='list' && !id){
    const {projects,ids,progress}=readSites(root)
    return projects.map((title,i)=>({title,id:ids[i],milestones:progress[i]}))
  }
  throw Error('Usage: node scripts/sites.mjs list | create <slug> <title> [milestone ...] | status <slug> <number> <open|active|blocked|done>')
}
try { console.log(JSON.stringify(run(),null,2)) }
catch(error){console.error(error.message);process.exitCode=1}
