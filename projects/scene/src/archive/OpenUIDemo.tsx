import { useState } from 'react'
import { DecisionDesk, type Letter } from './DecisionDesk'
import { atlasId, flowApi } from '../flowModel'
import { mount } from '../mount'

const base={revision:'example',status:'pending',createdAt:'2026-01-01T00:00:00Z'} as const
const samples:Letter[]=[
  {...base,id:'launch',asker:'Studio.Lab',title:'Which cover should we print?',kind:'choice',
    context:'We tested three covers for our first field guide with 240 readers. The chart shows first-choice votes. Indigo led overall, while the print team can deliver Moss two days sooner.',
    options:['Indigo','Moss','Coral'],
    evidence:{metrics:[{label:'Readers',value:'240'},{label:'Indigo share',value:'45%'},{label:'Lead',value:'24 votes'}],
      chart:[{label:'Indigo',value:108},{label:'Moss',value:84},{label:'Coral',value:48}]}},
  {...base,id:'print',asker:'Print.Desk',title:'Approve a second print run?',kind:'approval',
    context:'Orders have climbed for six weeks. A second run of 500 copies costs $1,200. Review orders by week before recording a sample approval.',
    evidence:{metrics:[{label:'In stock',value:'64'},{label:'Unit cost',value:'$2.40'},{label:'Lead time',value:'8 days'}],
      chart:[22,27,35,33,41,52].map((value,i)=>({label:'W'+(i+1),value}))}},
  {...base,id:'note',asker:'Editorial',title:'What should the welcome note say?',kind:'text',
    suggestion:'Welcome to the trail. Take your time and enjoy the little things along the way.',
    context:'The first 100 guides will include a handwritten welcome card. Draft a short line for a reader about to set out on their first walk.'},
  flowApi.read(),
]
function Demo(){
  const [records,set]=useState(samples)
  return <DecisionDesk demo records={records} refresh={()=>set(samples)} reply={async(row,answer)=>{
    const result = row.id===atlasId
      ? flowApi.confirm(row,{id:row.id,revision:row.revision,answer})
      : {...row,status:'resolved' as const,answer}
    if(!result)throw Error('Reset the sample to try this decision again.')
    set(previous=>previous.map(item=>item.id===row.id?result:item))
  }}/>
}
mount(<Demo/>)
