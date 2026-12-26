import { createInterface } from "node:readline/promises"
import { readFile, stat } from "node:fs/promises"
import { resolve } from "node:path"
import { homedir } from "node:os"
import { spawnSync } from "node:child_process"
import { clean } from "./protocol.mjs"

export function formatMarkdown(source) {
  let fence = ""
  const color = (n,s) => "\x1b["+n+"m"+s+"\x1b[0m"
  return source.split("\n").map(raw => {
    const line = clean(raw.replaceAll("\t","    "))
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)
    if (marker && (!fence || marker[1].startsWith(fence))) {
      fence = fence ? "" : marker[1]
      return color("2",line)
    }
    if (fence) return color("36",line)
    if (/^#{1,6} /.test(line)) return color("1;35",line)
    if (/^>/.test(line)) return color("33",line)
    return line.replace(/\*\*([^*]+)\*\*|`([^`]+)`/g,(_,bold,code)=>bold ? color(1,bold) : color(36,code))
  }).join("\n")
}

async function main() {
  const cwd = JSON.parse(process.env.HERDR_PLUGIN_CONTEXT_JSON || "{}").focused_pane_cwd || process.cwd()
  let path = process.argv[2]
  if (!path) {
    const rl = createInterface({input:process.stdin,output:process.stdout})
    try { path = await rl.question("Markdown path in "+clean(cwd)+" [README.md]  ") || "README.md" }
    finally { rl.close() }
  }
  const file = path.startsWith("~/") ? resolve(homedir(),path.slice(2)) : resolve(cwd,path)
  const info = await stat(file)
  if (!info.isFile() || info.size > 1048576) throw Error("Choose a regular file up to 1 MiB.")
  const text = await readFile(file,"utf8")
  if (text.includes("\0")) throw Error("Cannot display a binary file.")
  const output = formatMarkdown(text)
  if (!process.stdout.isTTY) { console.log(output); return }
  const result = spawnSync("less",["-R"],{stdio:["pipe","inherit","inherit"],input:output,
    env:{...process.env, LESSSECURE:"1", LESS:""}})
  if (result.error) console.log(output)
}

if (import.meta.main) main().catch(error=>{ console.error(clean(error.message)); process.exitCode = 1 })
