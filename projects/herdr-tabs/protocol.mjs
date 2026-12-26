export const demo = "https://herdr-demo.invalid/"
export function address(input) {
  let value = input.trim()
  if (value === "demo") return demo
  if (!value || /[\s\\\x00-\x1f\x7f]/.test(value)) throw Error("Enter a web address")
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#]|$)/i.test(value)) value = "http://" + value
  else if (!value.includes("://") && !value.includes(":")) value = "https://" + value
  if (!/^https?:\/\//i.test(value)) throw Error("Use HTTP or HTTPS")
  const url = new URL(value)
  if (url.username || url.password) throw Error("Remove login details from the address")
  return url.href
}

// Never copy page-supplied terminal control sequences into the host.
export const clean = text => text.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, "")
export const removeImage = id => "\x1b_Ga=d,d=I,i=" + id + ",q=2\x1b\\"
export const erase = removeImage(73) + removeImage(74)
export function frame(png, cols, rows, id = 73) {
  const data = png.toString("base64")
  let output = "\x1b[3;1H"
  for (let i = 0; i < data.length; i += 4096) {
    const first = i === 0 ? "a=T,i=" + id + ",p=1,q=2,C=1,f=100,c=" + cols + ",r=" + rows + "," : ""
    output += "\x1b_G" + first + "m=" + Number(i + 4096 < data.length) + ";" + data.slice(i,i+4096) + "\x1b\\"
  }
  return output
}

const keys = { A:"ArrowUp", B:"ArrowDown", C:"ArrowRight", D:"ArrowLeft", H:"Home", F:"End",
  "3~":"Delete", "5~":"PageUp", "6~":"PageDown", Z:"Shift+Tab" }

// Preserve incomplete escape sequences across PTY reads. A paste is one literal
// string, even when it contains a newline or a shortcut.
export function decoder() {
  let buffer = ""
  return (chunk, flush = false) => {
    buffer += chunk
    const events = []
    while (buffer) {
      if (buffer.startsWith("\x1b[200~")) {
        const end = buffer.indexOf("\x1b[201~",6)
        if (end < 0 && buffer.length < 1024 * 1024) break
        if (end < 0) { buffer = ""; break }
        events.push({paste:buffer.slice(6,end)})
        buffer = buffer.slice(end+6)
      } else if (buffer.startsWith("\x1b[")) {
        const match = /^\x1b\[([0-?]*[ -/]*[@-~])/.exec(buffer)
        if (!match && !flush && buffer.length < 128) break
        if (!match) { buffer = ""; break }
        const seq = match[1]
        buffer = buffer.slice(match[0].length)
        const mouse = /^<(\d+);(\d+);(\d+)([Mm])$/.exec(seq)
        if (mouse) events.push({button:+mouse[1], col:+mouse[2], row:+mouse[3], up:mouse[4]==="m"})
        else if (keys[seq]) events.push({key:keys[seq]})
        else if (seq==="I" || seq==="O") events.push({focus:seq==="I"})
      } else {
        if (buffer==="\x1b" && !flush) break
        const char = String.fromCodePoint(buffer.codePointAt(0))
        events.push({char})
        buffer = buffer.slice(char.length)
      }
    }
    return events
  }
}
