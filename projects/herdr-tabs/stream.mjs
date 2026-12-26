import { setTimeout as wait } from "node:timers/promises"
import { once } from "node:events"
import sharp from "sharp"
import { frame, removeImage } from "./protocol.mjs"

export class Stream {
  active = false
  epoch = 0
  sequence = 0
  control = Promise.resolve()
  constructor(channel, out, report, failed) {
    this.channel = channel
    this.out = out
    this.report = report
    this.failed = failed
    channel.on("Page.screencastFrame", event => this.consume(event))
  }

  change(active, cols, rows, detail) {
    const epoch = ++this.epoch
    this.active = false
    this.control = this.control.then(async () => {
      if (epoch !== this.epoch) return
      if (this.started) await this.channel.send("Page.stopScreencast")
      this.started = false
      if (!active || epoch !== this.epoch) return
      this.cols = cols
      this.rows = rows
      this.detail = detail
      this.active = true
      this.since = performance.now()
      this.sent = 0
      // Keep one outstanding frame. The next ACK requests the latest compositor
      // output, so a drag never waits behind an entire queue of stale pictures.
      await this.channel.send("Page.startScreencast", {
        format:detail ? "png" : "jpeg", quality:86,
        maxWidth:detail ? 1800 : 960,
        maxHeight:detail ? 1200 : 680,
        maxFramesInFlight:1, sendLastFrame:true
      })
      this.started = true
    }).catch(this.failed)
    return this.control
  }

  async consume({data,sessionId}) {
    const epoch = this.epoch
    const start = performance.now()
    try {
      if (this.writing || !this.active) return
      this.writing = true
      try {
        const input = Buffer.from(data,"base64")
        const png = this.detail ? input : await sharp(input).png({compressionLevel:1}).toBuffer()
        // Alternate image IDs. Keep the previous placement visible throughout
        // the next image upload, which spans many terminal reads.
        const id = 73 + (this.sequence++ % 2)
        const message = frame(png,this.cols,this.rows,id) + removeImage(147-id)
        if (epoch !== this.epoch) return
        if (!this.out.write(message)) await once(this.out,"drain")
        this.sent++
        const now = performance.now()
        if (now-this.since >= 1000) {
          this.report(Math.round(this.sent*1000/(now-this.since)))
          this.sent = 0
          this.since = now
        }
        const remaining = 70 - (now-start)
        if (remaining > 0) await wait(remaining)
      } finally { this.writing = false }
    } catch {
      if (epoch === this.epoch) this.failed()
    } finally {
      await this.channel.send("Page.screencastFrameAck",{sessionId}).catch(()=>{})
    }
  }
  async close() {
    await this.change(false)
  }
}
