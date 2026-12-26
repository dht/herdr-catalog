// Injected into the fixed Studio pages as a closure. No provider key is sent to WebKit.
function installAppAssistant(session) {
  window.studioRequest=async (action,body)=>{
    if(!['revise','video','speech'].includes(action))throw Error('Unknown request')
    const response=await fetch('/api/studio/'+action,{method:'POST',redirect:'error',cache:'no-store',
      headers:{'Content-Type':'application/json','X-Clay-Studio':session},body:JSON.stringify(body)})
    const value=await response.json()
    if(!response.ok)throw Error(value.error||'The request failed.')
    return value
  }
  const host=document.createElement('div')
  host.style.cssText='position:fixed;bottom:16px;right:18px;z-index:2147483646;max-width:calc(100vw - 36px);font:14px/1.45 system-ui,sans-serif;'
  const ui=host.attachShadow({mode:'open'})
  ui.innerHTML=`
    <style>
    *{box-sizing:border-box} [hidden]{display:none!important}
    button,textarea{font:inherit;color:inherit;border:1px solid #39455b;border-radius:9px;background:#1c273a;padding:9px 13px}
    button{cursor:pointer;font-weight:600}button:hover,textarea:focus{border-color:#76dfc4}
    button:disabled{opacity:.55;cursor:wait}
    .primary{background:#76dfc4;color:#09281f;border-color:#76dfc4}
    #show{float:right;border-radius:24px;box-shadow:0 4px 18px #0005;color:#98f4db;background:#142c2b;border-color:#37786a}
    section{color:#f2f5fa;padding:16px;width:min(392px,calc(100vw - 36px));border-radius:18px;max-height:calc(100vh - 36px);overflow:auto;background:#121a28;border:1px solid #36445d;box-shadow:0 12px 60px #0008}
    header,footer{display:flex;align-items:center;justify-content:space-between;gap:8px}
    header b{font-size:16px} header button{padding:3px 9px}
    p,small{color:#adbcd3;margin:10px 0;display:block}small{font-size:12px}
    textarea,pre{display:block;width:100%;background:#0d1420;white-space:pre-wrap;overflow-wrap:anywhere;max-height:24vh;overflow:auto;resize:vertical}
    textarea{min-height:80px;outline:none}
    pre{font:inherit;border-radius:9px;padding:10px;margin:7px 0}
    summary{cursor:pointer;color:#91e3cc}#feedback{color:#ffc68f}#feedback:empty{display:none}
    </style>
    <button id="show" hidden>✦ Ask about this app</button>
    <section id="panel" hidden aria-label="App assistant">
      <header><b>App assistant</b><button id="close" aria-label="Close assistant">×</button></header>
      <div id="compose">
        <p>Choose a paragraph or control, then describe your change.</p>
        <textarea id="prompt" rows="3" maxlength="1200" dir="auto" placeholder="What would you like to change?" aria-label="Requested change"></textarea>
        <small>For voice input, place the cursor here and use your Mac’s Dictation shortcut.</small>
        <footer><button id="dictate">Dictate</button><button class="primary" id="preview">Review request</button></footer>
      </div>
      <div id="review" hidden>
        <p id="target"></p><details open id="details"><summary>Selected content</summary><pre id="current" dir="auto"></pre></details>
        <small id="request"></small>
        <div id="result" hidden><b>Proposed change</b><pre id="proposed" dir="auto"></pre></div>
        <small id="disclosure">Send this request and selection to OpenAI. API usage may incur a charge. The edit stays pending until you apply it.</small>
        <footer><button id="back">Back</button><button id="send" class="primary">Send to OpenAI</button><button hidden id="apply" class="primary">Apply change</button></footer>
      </div>
      <p id="feedback" role="status"></p>
    </section>`
  document.body.append(host)
  const el=id=>ui.getElementById(id)
  let active, target, replacement, generation=0
  function feedback(text=''){el('feedback').textContent=text}
  function reset(){
    generation++
    target=null
    replacement=null
    feedback()
    el('compose').hidden=false
    el('review').hidden=true
    el('details').open=true
    el('send').hidden=el('send').disabled=el('disclosure').hidden=false
    el('send').textContent='Send to OpenAI'
    el('apply').hidden=el('result').hidden=true
    for(const id of ['current','proposed','request','target'])el(id).textContent=''
  }
  function close(){
    reset()
    el('panel').hidden=true
    el('show').hidden=!active
  }
  function focus(){
    if(!active)return
    reset()
    el('show').hidden=true
    el('panel').hidden=false
    el('prompt').focus()
  }
  el('show').onclick=focus
  el('close').onclick=close
  el('back').onclick=focus
  el('dictate').onclick=()=>{
    el('prompt').focus()
    feedback('Press the Dictation key on your keyboard, then speak. You can edit the text before sending.')
  }
  el('preview').onclick=()=>{
    const instruction=el('prompt').value.trim()
    if(!instruction)return feedback('Describe one change first.')
    try{
      const {label,text}=active.context()
      if(typeof text!=='string'||!label)throw Error('Select a target in the app.')
      if(text.length>8000)throw Error('Choose a shorter selection, up to 8,000 characters.')
      target={instruction,label,text}
      el('target').textContent=label
      el('current').textContent=text||'(Empty)'
      el('request').textContent=instruction
      el('compose').hidden=true
      el('review').hidden=false
      feedback()
    }catch(error){feedback(error.message)}
  }
  el('send').onclick=async()=>{
    if(!target||el('send').disabled)return
    const before=generation
    el('send').disabled=true
    el('send').textContent='Preparing edit…'
    try{
      const answer=await window.studioRequest('revise',{...target,confirmed:true})
      if(before!==generation)return
      replacement=answer.replacement
      el('details').open=false
      el('proposed').textContent=replacement
      el('send').hidden=el('disclosure').hidden=true
      el('apply').hidden=el('result').hidden=false
    }catch(error){
      if(before!==generation)return
      feedback(error.message)
      el('send').textContent='Send again'
      el('send').disabled=false
    }
  }
  el('apply').onclick=()=>{
    if(!replacement)return
    try{
      active.apply(replacement)
      el('prompt').value=''
      close()
    }catch(error){feedback(error.message||'Selection changed. Choose the target again.')}
  }
  ui.addEventListener('keydown',event=>{if(event.key==='Escape')close()})
  window.appAssistant={focus,register(adapter){active=adapter;close()}}
  window.addEventListener('hashchange',close)
}
