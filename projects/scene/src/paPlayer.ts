// One network response per announcement. Keep a local copy for WebKit builds
// that reject MP3 MediaSource playback even when feature detection succeeds.
export async function playStream(response:Response,context:AudioContext,volume:number,signal:AbortSignal){
  signal.throwIfAborted()
  if(!response.ok)throw Error('Speech unavailable.')
  if(response.body && window.MediaSource?.isTypeSupported?.('audio/mpeg') && window.Audio){
    const backup=response.clone()
    let playing=false
    try {
      await playMedia(response.body,volume,signal,()=>{playing=true})
      void backup.body?.cancel().catch(()=>{})
      return
    } catch(error){
      // Never repeat a partial announcement after a stream or decode error.
      if(playing || signal.aborted){
        void backup.body?.cancel().catch(()=>{})
        throw error
      }
      response=backup
    }
  }
  const bytes=await response.arrayBuffer()
  signal.throwIfAborted()
  if(!bytes.byteLength)throw Error('Empty announcement.')
  const clip=await context.decodeAudioData(bytes)
  signal.throwIfAborted()
  if(!clip.length)throw Error('Empty announcement.')
  const source=context.createBufferSource()
  const gain=context.createGain()
  gain.gain.value=volume
  source.buffer=clip
  source.connect(gain)
  gain.connect(context.destination)
  const events=new AbortController()
  try {
    await new Promise<void>((resolve,reject)=>{
      signal.addEventListener('abort',()=>{
        reject(signal.reason)
        source.stop()
      },{signal:events.signal})
      source.onended=()=>signal.aborted?reject(signal.reason):resolve()
      source.start()
    })
  } finally {
    events.abort()
    source.onended=null
    source.disconnect()
    gain.disconnect()
  }
}

async function playMedia(body:ReadableStream<Uint8Array>,volume:number,signal:AbortSignal,started:()=>void){
  const media=new window.MediaSource()
  const player=new window.Audio()
  const url=URL.createObjectURL(media)
  const reader=body.getReader()
  const events=new AbortController()
  let timer:ReturnType<typeof setTimeout>|undefined
  try {
    await new Promise<void>((resolve,reject)=>{
      const options={signal:events.signal}
      const fail=()=>reject(Error('Unable to stream speech.'))
      signal.addEventListener('abort',()=>reject(signal.reason),options)
      player.addEventListener('error',fail,options)
      let playing=false,complete=false
      player.addEventListener('ended',()=>{
        if(playing && complete && !signal.aborted)resolve()
        else fail()
      },options)
      player.addEventListener('playing',()=>{
        playing=true
        clearTimeout(timer)
        started()
      },options)
      media.addEventListener('sourceopen',()=>{
        try {
          const buffer=media.addSourceBuffer('audio/mpeg')
          // Append only after the preceding SourceBuffer update finishes.
          async function append(){
            try {
              const {done,value}=await reader.read()
              if(events.signal.aborted)return
              if(done){
                complete=true
                media.endOfStream()
              }
              else buffer.appendBuffer(new Uint8Array(value))
            } catch {fail()}
          }
          buffer.addEventListener('error',fail,options)
          buffer.addEventListener('updateend',append,options)
          void append()
        } catch {fail()}
      },{...options,once:true})
      timer=setTimeout(fail,6000)
      player.volume=volume
      player.src=url
      void player.play().catch(fail)
    })
  } finally {
    clearTimeout(timer)
    events.abort()
    void reader.cancel().catch(()=>{})
    player.pause()
    player.removeAttribute('src')
    player.load()
    URL.revokeObjectURL(url)
  }
}
