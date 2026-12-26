import { useEffect, useState } from 'react'
import source from '../../../herdr/data/state.example.json'
import { readOverview, type Overview } from './companyOverview'

const fallback:Overview={board:source,assignments:[],revision:0}

export function useOverview(){
  const [overview,setOverview]=useState(fallback)
  const [offline,setOffline]=useState(false)
  useEffect(()=>{
    let timer:number, request:AbortController | undefined, previous=''
    async function refresh(){
      if (document.hidden || request) return
      const controller=new AbortController()
      request=controller
      const deadline=window.setTimeout(()=>controller.abort(),7000)
      try{
        const data=await readOverview(controller.signal)
        if(request!==controller)return
        // A board edit need not change the roster revision. Avoid rebuilding a
        // settled physics simulation when the projection has not changed.
        const next=JSON.stringify([data.boardRevision ?? data.board,data.assignments])
        if(next!==previous){previous=next;setOverview(data)}
        setOffline(false)
      }catch{
        if(request===controller)setOffline(true)
      }finally{
        window.clearTimeout(deadline)
        if(request===controller){
          request=undefined
          timer=window.setTimeout(refresh,5000)
        }
      }
    }
    function stop(){
      window.clearTimeout(timer)
      request?.abort()
      request=undefined
    }
    function visibility(){
      stop()
      if(!document.hidden)void refresh()
    }
    document.addEventListener('visibilitychange',visibility)
    void refresh()
    return ()=>{stop(); document.removeEventListener('visibilitychange',visibility)}
  },[])
  const notice=offline?<span role="status" style={{position:'fixed',left:12,bottom:12,zIndex:8,
    background:'#211b2d',color:'#f1e7ff',font:'12px system-ui',borderRadius:6,padding:'5px 9px',pointerEvents:'none'}}>
    {overview===fallback?'Offline · saved board':'Offline · last synced view'}
  </span>:null
  return {overview,notice}
}
