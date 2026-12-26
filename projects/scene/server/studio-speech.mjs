import {closeSync, fsyncSync, fstatSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {credential} from './pa-voice.mjs'
import {RequestError} from './local.mjs'

// Only this preset and this text-to-speech endpoint are available to Voice design.
const endpoint='https://api.elevenlabs.io/v1/text-to-speech/EXAVITQu4vr4xnSDxMaL?output_format=wav_24000'
const maxBytes=8*1024*1024
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function verifyWave(data) {
  // Decode the 24 kHz mono PCM returned for wav_24000. Accept ancillary RIFF
  // chunks, but never publish an empty, truncated or compressed payload.
  if (data.length<44 || data.toString('latin1',0,4)!=='RIFF' || data.toString('latin1',8,12)!=='WAVE' ||
      data.readUInt32LE(4)!==data.length-8) throw Error()
  let format=false, audible=false, frames=0
  for(let pos=12;pos<data.length;){
    const id=data.toString('latin1',pos,pos+4),size=data.readUInt32LE(pos+4)
    pos+=8
    const end=pos+size
    if (end+(size%2)>data.length) throw Error()
    if (id==='fmt ') {
      if (format || size<16 || data.readUInt16LE(pos)!==1 || data.readUInt16LE(pos+2)!==1 ||
          data.readUInt32LE(pos+4)!==24000 || data.readUInt32LE(pos+8)!==48000 ||
          data.readUInt16LE(pos+12)!==2 || data.readUInt16LE(pos+14)!==16) throw Error()
      format=true
    } else if (id==='data') {
      if (!format || frames || size%2 || size<2400) throw Error()
      frames=size/2
      for (let i=pos;i<end;i+=2) if (Math.abs(data.readInt16LE(i))>4) audible=true
    }
    pos=end+(size%2)
  }
  if (!audible) throw Error()
}

function folder(dir) {
  if (!lstatSync(dir,{throwIfNoEntry:false})) mkdirSync(dir,{mode:0o700})
  const stat=lstatSync(dir)
  if (!stat.isDirectory() || stat.uid!==process.getuid() || (stat.mode&0o022)) throw Error()
}

export async function speech(root,body,{env=process.env,send=fetch}={}) {
  if (body?.confirmed!==true) throw new RequestError(403,'Confirm the cost of this speech take first.')
  const {mode,text,requestId}=body
  if (Object.keys(body).length!==4 || !['narration','announcement'].includes(mode) ||
      typeof requestId!=='string' || !uuid.test(requestId) ||
      typeof text!=='string' || text.length>900 || !text.trim() || !/\p{L}/u.test(text) ||
      /[\x00-\x08\x0b-\x1f\x7f]/.test(text)) throw new RequestError(400,'Use up to 900 characters of spoken text.')
  if (/-----BEGIN [^\n]*PRIVATE KEY|\b(?:sk-|gh[pors]_|github_pat_|AKIA|xox[baprs]-)[\w-]{10,}|\bbearer\s+\S+|(?:password|secret|token|api[_-]?key)["']?\s*[:=]/i.test(text))
    throw new RequestError(400,'Remove possible credentials from the script.')
  const scratch=join(root,'..','scratchpad')
  const key=credential(root,scratch,env)
  if (!key) throw new RequestError(503,'The speech key is unavailable. Local preview still works with an installed voice.')
  const out=join(scratch,'voice-and-audio-outputs'),work=join(out,'private')
  const filename='clay-'+mode+'-'+requestId+'.wav'
  const temp=join(work,'speech-'+requestId+'.part'),final=join(out,filename)
  let fd
  try {
    folder(out)
    folder(work)
    // Consume this approval once, including failures and ambiguous network outcomes.
    writeFileSync(join(work,'speech-'+requestId+'.receipt'),'',{flag:'wx',mode:0o600,flush:true})
    fd=openSync(temp,'wx+',0o600)
  } catch (error) {
    if (error.code==='EEXIST') throw new RequestError(409,'This speech request was already submitted.')
    throw new RequestError(503,'Check the voice output folder. No request was sent.')
  }
  try {
    const response=await send(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(65000),
      headers:{'xi-api-key':key,'content-type':'application/json',accept:'audio/wav'},
      body:JSON.stringify({text,model_id:'eleven_multilingual_v2',
        voice_settings:{stability:mode==='narration' ? .65 : .5,similarity_boost:.75}})})
    const size=Number(response.headers.get('content-length')??0)
    if (response.status!==200 || size>maxBytes ||
        !/^audio\/(?:x-)?wav(?:;|$)/i.test(response.headers.get('content-type')||'')) {
      await response.body?.cancel()
      throw Error()
    }
    let total=0
    for await (const chunk of response.body) {
      total+=chunk.byteLength
      if (total>maxBytes) throw Error()
      writeFileSync(fd,chunk)
    }
    fsyncSync(fd)
    if ((size && size!==total) || fstatSync(fd).size!==total) throw Error()
    const data=readFileSync(temp)
    verifyWave(data)
    linkSync(temp,final)
    try { unlinkSync(temp) } catch { /* The verified take is already published. */ }
    return {audio:data.toString('base64'),mime:'audio/wav',filename}
  } catch {
    // Preserve any transferred bytes privately. No retry, raw errors, or provider diagnostics.
    throw new RequestError(502,'Could not verify a saved speech take. Credits may have been used. Check the original request before generating again.')
  } finally {closeSync(fd)}
}
