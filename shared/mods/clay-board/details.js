import { div } from "gpui-kit";
import { h_flex, v_flex, h_virtual_list, Scrollbar, VirtualListScrollHandle } from "gpui-base";
import { appHome, exec, shared, setShared } from "herdr";

/** @typedef {Record<string, `#${string}`>} Palette */
const selection = "clay.agent.preview";
const eventWidth = 146;

/** @param {number} at */
function clock(at) {
  const d = new Date(at);
  const two = (/** @type {number} */ n) => String(n).padStart(2, "0");
  return [two(d.getHours()), two(d.getMinutes()), two(d.getSeconds())].join(":");
}

/** @param {number} n */
function quantity(n) {
  if (n < 1000) return String(n);
  return (n >= 1e6 ? (n/1e6).toFixed(2) + "M" : (n/1000).toFixed(1) + "k");
}

/** Merge adjacent low-level requests between milestones. Keep work reports,
 * run boundaries and delegation events in local time.
 * @param {Record<string,any>} row */
function events(row) {
  const reports = row.kind === "agent" ? row.updates ?? [] : [];
  const raw = [...row.timeline, ...reports].sort((a,b) => a.at-b.at);
  /** @type {{at:number,title:string,tone:string,count:number}[]} */
  const items = [];
  for (const e of raw) {
    const title = e.stage || e.label;
    const request = ["Tool run", "Command requested", "Tool requested", "Wait for tool", "Agent update"].includes(title);
    const prev = items.at(-1);
    if (request && prev?.title === "Requests") {
      prev.count += e.count || 1;
      prev.at = e.at;
      continue;
    }
    if (e.stage && prev?.title === title) continue;
    const tone = ["Run completed","Completed"].includes(title) ? "done" :
      ["Run stopped","Blocked"].includes(title) ? "blocked" : e.stage ? "accent" : "working";
    items.push({at:e.at, title:request ? "Requests" : title, tone, count:e.count || 1});
  }
  return items;
}

export class Details {
  key = "";
  next = 0;
  busy = false;
  scroll = VirtualListScrollHandle.new();
  wheelDelta = 0;
  wheelTime = 0;

  /** Vertical wheel motion reveals items beyond either edge. Horizontal swipes
   * stay with the native list so trackpad inertia and the scrollbar still work.
   * @param {import("gpui-kit").ScrollWheelEvent} event @param {import("gpui-kit").Context} cx */
  wheel(event, cx) {
    const {x,y} = event.delta;
    if (!y || Math.abs(x) >= Math.abs(y) || !this.items.length) return;
    const width = this.scroll.viewport_size().width;
    if (!width || this.items.length * eventWidth <= width) return;
    cx.stop_propagation();
    const now = Date.now();
    if (event.touch_phase === "started" || now - this.wheelTime > 240 || y * this.wheelDelta < 0)
      this.wheelDelta = 0;
    this.wheelTime = now;
    this.wheelDelta += event.delta_lines?.y ? Math.sign(y) * 32 : y;
    const steps = Math.trunc(this.wheelDelta / 32);
    if (!steps) return;
    this.wheelDelta %= 32;
    const left = this.scroll.offset().x;
    // A virtual list reveals an item with the smallest possible scroll.
    const index = steps > 0 ? Math.ceil((left - 0.5) / eventWidth) - steps
      : Math.floor((left + width + 0.5) / eventWidth) - steps - 1;
    this.scroll.scroll_to_item(Math.max(0, Math.min(this.items.length - 1, index)));
    cx.notify();
  }
  /** @type {ReturnType<typeof events>} */
  items = [];
  /** @type {Record<string,any> | null} */
  record = null;

  clear() {
    this.key = "";
    this.record = null;
    this.items = [];
  }

  /** Only poll while a specific child is selected. Never pass an address to Core.
   * @param {string} key @param {import("gpui-kit").AsyncContext} cx */
  poll(key, cx) {
    if (this.busy || (key === this.key && Date.now() < this.next)) return;
    this.busy = true;
    cx.spawn(async ctx => {
      let detail = null;
      try {
        const { address, created } = JSON.parse(key);
        if (!/^codex:t\d{1,12}:(?:[a-f0-9]{24}|job-\d{1,24})$/.test(address) ||
          !Number.isSafeInteger(created) || created < 0) throw Error("Invalid reference");
        const script = appHome() + "/mods/clay-agents/details.py";
        const result = await exec("/usr/bin/python3", ["-B", script, address, String(created)], {timeout: 3500});
        if (result.code === 0 && result.stdout.length <= 24576) {
          const row = JSON.parse(result.stdout);
          if (row?.created === created && ["agent", "task"].includes(row.kind)) detail = row;
        }
      } catch { /* User-safe unavailable state only. */ }
      finally {
        this.busy = false;
        if (key === shared(selection)) {
          const follow = this.key !== key || this.scroll.offset().x +
            this.scroll.viewport_size().width >= this.scroll.content_size().width - 2;
          this.items = detail ? events(detail) : [];
          if (this.key !== key) this.wheelDelta = 0;
          if (follow && this.items.length) this.scroll.scroll_to_item(this.items.length - 1);
          this.key = key;
          this.record = detail;
          this.next = Date.now() + 4000;
          ctx.notify();
        }
      }
    });
  }

  /** @param {Palette} t @param {string} key */
  render(t, key) {
    const root = v_flex().id("child-activity").size_full().min_h(0).overflow_hidden()
      .border_t(1).border_color(t.border).bg(t.chrome).text_color(t.foreground).text_size(12)
      .px(12).pb(6).on_scroll_wheel((e, cx) => this.wheel(e, cx));
    const header = h_flex().h(38).flex_none().items_center().gap(9);
    const close = h_flex().id("close-activity").role("button").accessibility_label("Close activity timeline")
      .size(24).flex_none().rounded(5).items_center().justify_center().text_size(17).cursor_pointer()
      .hover(s => s.bg(t.hover)).on_click(() => setShared(selection, "")).child("×");
    const row = this.record;
    if (key !== this.key || !row) {
      return root.child(header.child(div().flex_1().child(key !== this.key ?
        "Reading activity…" : "Activity unavailable. The child may have ended or its session may have closed.")).child(close));
    }
    const task = row.kind === "task";
    const latest = task ? null : row.updates?.at(-1);
    const status = row.status || "unknown";
    const tests = [...(row.updates ?? [])].reverse().find(r => r.title === latest?.title && Number.isSafeInteger(r.tests))?.tests;
    const purpose = latest?.title || (task ? "Background process" : "");
    const info = [purpose, latest?.file, row.runs + " run starts", row.tools + " tool requests"].filter(Boolean).join(" · ");
    header.child(div().size(8).rounded_full().flex_none().bg(t[status] || t.muted).tooltip(status))
      .child(div().font_semibold().max_w(160).truncate().child(row.name))
      .child(div().id("activity-assignment").flex_1().min_w(0).truncate().tooltip(task ? purpose : info)
        .child(purpose || status));
    if (tests != null) header.child(div().text_color(t.done).child(tests + " tests passed"));
    if (row.tokens) {
      const {total,output} = row.tokens;
      header.child(div().text_color(t.muted).text_size(11).flex_none()
        .tooltip(total + " total tokens including cached input · " + output + " output tokens")
        .child(quantity(total) + " tokens · " + quantity(output) + " output"));
    }
    root.child(header.child(close));
    const items = this.items;
    if (!items.length) return root.child(div().text_color(t.muted).child("No recent events"));
    const rail = h_virtual_list("activity-rail",items.length,eventWidth,
      i => items[i].at + "/" + i,
      range => items.slice(range.start,range.end).map((item,j) => {
        const i = range.start + j;
        const title = item.title === "Requests" ? item.count + (item.count === 1 ? " request" : " requests")
          : item.title + (item.count > 1 ? " ×" + item.count : "");
        const at = clock(item.at);
        return v_flex().w(eventWidth).h(52).accessibility_label(at + " " + title)
          .child(div().pl(11).text_size(11).text_color(t.muted).child(at))
          .child(h_flex().items_center().h(14)
            .child(div().w(11).h(2).bg(i === 0 ? t.surface : t.border))
            .child(div().size(7).rounded_full().bg(t[item.tone] || t.muted))
            .child(div().flex_1().h(2).bg(i + 1 === items.length ? t.surface : t.border)))
          .child(div().pl(11).font_medium().truncate().child(title));
      })).track_scroll(this.scroll).size_full();
    return root.child(v_flex().relative().flex_1().min_h(0).bg(t.surface).rounded(8).pt(5)
      .child(rail).child(Scrollbar.horizontal("activity-rail").absolute().inset_0()));
  }
}
