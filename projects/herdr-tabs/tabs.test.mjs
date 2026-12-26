import { test } from "node:test"
import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import { readFileSync } from "node:fs"
import { address, clean, decoder, demo, frame, removeImage } from "./protocol.mjs"
import { Stream } from "./stream.mjs"
import { formatMarkdown } from "./markdown.mjs"

test("desktop commands open separate reader and browser tabs",()=>{
  const config = JSON.parse(readFileSync(new URL("../../shared/mods/clay-tabs/mod.json",import.meta.url)))
  assert.equal(config.palette[0].args.props.reader,"markdown")
  assert.equal(config.palette[1].command,"clay-tabs.web")
})

test("local addresses and ordinary HTTPS without credentials",()=>{
  assert.equal(address("demo"),demo)
  assert.equal(address("localhost:5173/?view=effects"),"http://localhost:5173/?view=effects")
  assert.equal(address("[::1]:8080"),"http://[::1]:8080/")
  assert.equal(address("example.com"),"https://example.com/")
  for(const value of ["javascript:alert(1)","file:///tmp/foo","https://a:b@x.invalid","data:text/plain,hello","http://bad host"]) assert.throws(()=>address(value))
})

test("terminal control bytes cannot be emitted by a page",()=>{
  assert.equal(clean("\x1b]52;c;bad\x07\x9b\r\nשלום"),"]52;c;badשלום")
  assert.match(formatMarkdown("# Hello\n**strong**\n\x1b]bad\x07"),/\x1b\[1;35m# Hello/)
  assert(!formatMarkdown("\x1b]bad\x07").includes("\x1b"))
})

test("mouse, focus, escapes and bracketed paste survive chunk boundaries",()=>{
  const read = decoder()
  assert.deepEqual(read("\x1b[<0;9;"),[])
  assert.deepEqual(read("7M\x1b[O\x1b[200~abc"),[{button:0,col:9,row:7,up:false},{focus:false}])
  assert.deepEqual(read("\n\x03\x1b[201~\x1b[A"),[{paste:"abc\n\x03"},{key:"ArrowUp"}])
  assert.deepEqual(read("\x1b"),[])
  assert.deepEqual(read("",true),[{char:"\x1b"}])
})

test("graphics payload is lossless and each chunk fits the terminal",()=>{
  const data = Buffer.alloc(14001,4)
  const chunks = Array.from(frame(data,90,30).matchAll(/m=([01]);([a-zA-Z0-9+/=]+)/g))
  assert(chunks.length>1 && chunks.every(c=>c[2].length<=4096))
  assert.equal(chunks.at(-1)[1],"0")
  assert.deepEqual(Buffer.from(chunks.map(c=>c[2]).join(""),"base64"),data)
})

test("new image arrives before the previous placement is released and focus loss stops delivery",async()=>{
  const channel = new EventEmitter(), calls = [], output = []
  channel.send = async method => calls.push(method)
  const stream = new Stream(channel,{write:message=>output.push(message)},()=>{},assert.fail)
  await stream.change(true,120,50,true)
  const sample = {data:Buffer.from("sample").toString("base64"),sessionId:2}
  await stream.consume(sample)
  await stream.consume(sample)
  assert(output[0].includes("i=73,p=1") && output[0].endsWith(removeImage(74)))
  assert(output[1].includes("i=74,p=1") && output[1].endsWith(removeImage(73)))
  await stream.close()
  await stream.consume(sample)
  assert.equal(output.length,2)
  assert.equal(calls.filter(c=>c==="Page.screencastFrameAck").length,3)
  assert(calls.includes("Page.stopScreencast"))
})

test("a stale read cannot replace a newer document or execute remote images",async()=>{
  const code = readFileSync(new URL("../../shared/mods/clay-tabs/markdown.js",import.meta.url),"utf8")
    .replace(/^import .*$/gm,"").replace("export class Markdown","class Markdown")
  let finish
  const read = file => file==="first.md" ? new Promise(r=>{finish=r}) : Promise.resolve("![image](https://example.com)")
  const Markdown = Function("theme","EditorState","readTextFile",code+"\nreturn Markdown")(
    ()=>({}),{new:options=>({...options,release(){}})},read)
  const view = new Markdown(), work = []
  const cx = {spawn:fn=>work.push(fn(cx)),notify(){}}
  view.load(cx,"first.md")
  view.load(cx,"second.md")
  finish("old")
  await Promise.all(work)
  assert.equal(view.path,"second.md")
  assert(view.editor.readonly && view.editor.value.startsWith("![") && !view.preview.includes("!["))
  view.close()
})
