import { chromium } from "playwright"
import { stdin, stdout } from "node:process"
import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"
import { Stream } from "./stream.mjs"
import { address, clean, decoder, demo, erase } from "./protocol.mjs"

const example = fileURLToPath(new URL("./demo.html", import.meta.url))
const esc = "\x1b["
const reset = esc + "0m"
const line = (n, text, color = "0") => esc + n + ";1H" + esc + color + "m" + esc + "2K" +
  clean(text).slice(0, Math.max(0,stdout.columns-1)) + reset
const write = text => stdout.write(text)
const decode = decoder()
let browser, page, stream, timer, pending, dead = false, active = true
let cols, rows, width, height, previous, generation = 0, busy = false
let editing = null, status = "", reader = false, offset = 0, detail = false, holding = false
let rate = "", target = demo

function geometry() {
  cols = Math.max(1, stdout.columns)
  rows = Math.max(1, stdout.rows - 2)
  const scale = Math.min(1, 1800/(cols*9), 1200/(rows*19))
  width = Math.max(1, Math.round(cols * 9 * scale))
  height = Math.max(1, Math.round(rows * 19 * scale))
  previous = null
  generation++
}
function toolbar() {
  if (dead || !active) return
  const url = target === demo ? "demo" : target
  const bar = editing === null ? "  " + url : "  Go to  " + editing.slice(-Math.max(1,cols-12)) + "▏"
  const menu = " Back | Next | Reload | " + (reader ? "Page" : "Text") + " | Open in browser | " + (detail ? "Fast " : "Sharp") + " | Ctrl+L address  Ctrl+T text  Ctrl+C quit " + rate
  write(line(1,bar,"1;38;5;225;48;5;54") + line(2, editing !== null ?
    " Enter to load   Esc to cancel   e.g. localhost:5173 or demo" : status || menu, "38;5;253;48;5;237"))
}
function refreshStream() {
  rate = ""
  return stream.change(active && !reader && !dead, cols, rows, detail)
}

async function drawText() {
  if (busy || dead || !active || !reader) return
  const revision = generation
  busy = true
  try {
    const body = await page.locator("body").innerText({timeout:1500})
    const lines = body.slice(0,200000).split("\n").flatMap(s => {
      const text = clean(s)
      const size = Math.max(1,cols-2)
      return Array.from({length:Math.max(1, Math.ceil(text.length/size))}, (_,i)=>text.slice(i*size,(i+1)*size))
    })
    if (dead || !active || revision !== generation) return
    offset = Math.min(offset,Math.max(0,lines.length-rows))
    const output = Array.from({length:rows}, (_,i)=>line(i+3," " + (lines[i+offset] || ""))).join("")
    if (previous !== output) write(output)
    previous = output
  } catch {
    if (!dead && !status) { status = " Cannot read page. Ctrl+R to retry."; toolbar() }
  } finally { busy = false }
}
function redraw() {
  clearTimeout(timer)
  if (!reader || dead || !active) return
  drawText()
  timer = setInterval(drawText,1000)
}
function clear() {
  generation++
  offset = 0
  previous = null
  write(erase + esc + "2J")
  toolbar()
}
async function navigate(op, input) {
  try {
    if (op === "goto") target = address(input)
  } catch { status = " Use an HTTP(S) address without login details. Ctrl+L to retry."; toolbar(); return }
  status = " Loading…"
  if (reader) clear()
  else toolbar()
  try {
    const options = { waitUntil:"domcontentloaded", timeout:12000 }
    const response = op === "goto" ? await page.goto(target,options) : await page[op](options)
    status = response && !response.ok() ? " HTTP " + response.status() + "   Ctrl+R retry   Ctrl+L address" : ""
    if (/^https?:\/\//.test(page.url())) target = page.url()
  } catch { status = " Page unavailable. Check the server. Ctrl+R to retry or Ctrl+L to change address." }
  toolbar()
  redraw()
}
function external() {
  const mac = process.platform === "darwin"
  const destination = target === demo ? example : address(target)
  const child = spawn(mac ? "/usr/bin/open" : "xdg-open", [destination], {stdio:"ignore"})
  child.on("error", () => { status = " Cannot open the system browser."; toolbar() })
}
async function pointer(e) {
  if (e.row <= 2 && !holding) {
    if (e.up || e.button !== 0) return
    if (e.row === 1) return input({char:"\x0c"})
    if (editing !== null || status) return
    if (e.col <= 6) return navigate("goBack")
    if (e.col <= 13) return navigate("goForward")
    if (e.col <= 22) return input({char:"\x12"})
    if (e.col <= 29) return input({char:"\x14"})
    if (e.col <= 47) return external()
    if (e.col <= 55) { detail = !detail; refreshStream(); toolbar() }
    return
  }
  if (editing !== null) return
  if (e.button & 64) {
    const delta = (e.button & 1) ? 3 : -3
    if (reader) offset = Math.max(0,offset+delta)
    else {
      await move(e)
      await page.mouse.wheel(0,delta*22)
    }
    return
  }
  if (reader || (e.button & 3) !== 0 && !e.up) return
  await move(e)
  if (e.up && holding) { holding = false; await page.mouse.up() }
  else if (!(e.button & 32) && !e.up && !holding) { holding = true; await page.mouse.down() }
}
function move(e) {
  return page.mouse.move(Math.floor((e.col-.5)*width/cols), Math.max(0,Math.floor((e.row-2.5)*height/rows)))
}
async function input(e) {
  if (dead) return
  const c = e.char
  if (e.focus !== undefined) {
    if (active === e.focus) return
    active = e.focus
    refreshStream()
    if (!active && holding) { holding = false; await page.mouse.up() }
    toolbar()
    return
  }
  if (e.button !== undefined) return pointer(e)
  if (c === "\x0c") { editing = ""; status = ""; toolbar(); return }
  if (editing !== null) {
    if (c === "\x1b") editing = null
    else if (c === "\r" || c === "\n") {
      const value = editing
      editing = null
      if (value) return navigate("goto",value)
    } else if (c === "\x7f" || c === "\b") editing = editing.slice(0,-1)
    else editing = (editing+clean(e.paste ?? c ?? "")).slice(0,4096)
    toolbar()
    return
  }
  if (c === "\x12") return navigate("goto",target)
  if (c === "\x0f") return external()
  if (c === "\x14") { reader = !reader; clear(); refreshStream(); return }
  if (reader) {
    const by = {ArrowUp:-1, ArrowDown:1, PageDown:rows, PageUp:-rows, Home:-Infinity, End:Infinity}
    offset = Math.max(0,offset + (by[e.key] ?? 0))
    return
  }
  const key = e.key || ({"\r":"Enter","\n":"Enter","\t":"Tab","\x1b":"Escape","\x7f":"Backspace","\b":"Backspace","\x01":"Control+a"})[c]
  if (key) await page.keyboard.press(key)
  else if (e.paste) await page.keyboard.insertText(e.paste)
  else if (c && clean(c)) await page.keyboard.type(c)
}

async function close() {
  if (dead) return
  dead = true
  clearTimeout(timer)
  clearTimeout(pending)
  stdin.pause()
  stdin.setRawMode(false)
  write(erase + "\x1b[?1002l\x1b[?1006l\x1b[?1004l\x1b[?2004l\x1b[?25h\x1b[?1049l")
  await stream?.close().catch(()=>{})
  await browser?.close().catch(()=>{})
}
async function start() {
  if (!stdin.isTTY || !stdout.isTTY) throw Error("Run in a terminal")
  geometry()
  browser = await chromium.launch({channel:"chrome", chromiumSandbox:true, args:["--enable-gpu"]})
  const context = await browser.newContext({ viewport:{width,height}, acceptDownloads:false, serviceWorkers:"block" })
  await context.route("https://herdr-demo.invalid/**", route => route.request().url() === demo
    ? route.fulfill({path:example,contentType:"text/html; charset=utf-8"}) : route.abort())
  page = await context.newPage()
  context.on("page", popup => { if (popup !== page) popup.close().catch(()=>{}) })
  page.on("framenavigated", f => {
    if (f === page.mainFrame() && /^https?:\/\//.test(f.url())) {
      target = f.url()
      offset = 0
      toolbar()
    }
  })
  page.on("close",close)
  for (const signal of ["SIGHUP","SIGTERM","SIGINT"]) process.once(signal,close)
  write("\x1b[?1049h\x1b[?25l\x1b[?2004h\x1b[?1004h\x1b[?1006h\x1b[?1002h")
  stdin.setRawMode(true)
  stdin.setEncoding("utf8")
  stdin.resume()
  stream = new Stream(await context.newCDPSession(page), stdout, fps=>{
    rate = "  " + fps + " fps"
    toolbar()
  }, () => {
    if (dead) return
    status = " Graphics failed. Ctrl+T for text or Ctrl+O for browser."
    toolbar()
  })
  let queue = Promise.resolve()
  function receive(data,flush) {
    clearTimeout(pending)
    for (const e of decode(data,flush)) {
      if (e.char === "\x03") { close(); return }
      queue = queue.then(()=>input(e)).catch(()=>{ status = " Action unavailable. Ctrl+L to navigate."; toolbar() }).then(redraw)
    }
    if (!flush) pending = setTimeout(()=>receive("",true),60)
  }
  stdin.on("data",data=>receive(data,false))
  stdin.once("end",close)
  stdout.on("resize",()=>{
    geometry()
    clear()
    page.setViewportSize({width,height}).then(refreshStream).then(redraw).catch(()=>{})
  })
  await refreshStream()
  await navigate("goto",process.argv[2] || "demo")
}
start().catch(async error=>{
  if (stdin.isRaw) await close()
  else await browser?.close().catch(()=>{})
  console.error("Cannot start Web. Install Google Chrome and run in a terminal.",clean(error.message.split("\n")[0]))
  process.exitCode = 1
})
