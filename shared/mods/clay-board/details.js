import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, exec, shared, setShared, settings } from "herdr";

/** @typedef {Record<string, `#${string}`>} Palette */
const selection = "clay.agent.preview";

/** @param {number} at */
function clock(at) {
  const d = new Date(at);
  const two = (/** @type {number} */ n) => String(n).padStart(2, "0");
  return [two(d.getHours()), two(d.getMinutes()), two(d.getSeconds())].join(":");
}

/** @param {Palette} t @param {string} id @param {string} label @param {string} glyph @param {boolean} enabled */
function button(t, id, label, glyph, enabled = true) {
  return h_flex().id(id).role("button").accessibility_label(label).tooltip(label)
    .size(26).flex_none().items_center().justify_center().rounded(6).text_size(17)
    .text_color(enabled ? t.foreground : t.border)
    .when(enabled, el => el.cursor_pointer().hover(s => s.bg(t.hover))).child(glyph);
}

/** Keep reports distinct from lifecycle events. A reported completion can
 * precede the actual end of a run.
 * @param {Palette} t @param {Record<string,any>} row */
function events(t, row) {
  const reports = row.kind === "agent" ? row.updates ?? [] : [];
  const items = row.timeline.map((/** @type {Record<string,any>} */ event) => ({
    at: event.at,
    title: event.label + (event.count > 1 ? " ×" + event.count : ""),
    note: "",
    color: event.label === "Run completed" ? t.done : event.label === "Run stopped" ? t.blocked : t.working,
  }));
  for (const report of reports) {
    items.push({at: report.at, title: report.stage, note: report.title,
      color: report.stage === "Blocked" ? t.blocked : report.stage === "Completed" ? t.done : t.accent});
  }
  return items.sort((/** @type {{at:number}} */ a, /** @type {{at:number}} */ b) => a.at - b.at);
}

export class Details {
  key = "";
  next = 0;
  busy = false;
  width = 1120;
  page = 0;
  /** @type {Record<string,any> | null} */
  record = null;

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
        if (result.code === 0 && result.stdout.length <= 16384) {
          const row = JSON.parse(result.stdout);
          if (row?.created === created && ["agent", "task"].includes(row.kind)) detail = row;
        }
      } catch { /* User-safe unavailable state only. */ }
      finally {
        this.busy = false;
        if (key === shared(selection)) {
          if (this.key !== key) this.page = 0;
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
      .px(14).pb(8);
    const header = h_flex().h(38).flex_none().items_center().gap(8)
      .child(div().font_semibold().text_size(14).child("Activity"));
    const close = button(t, "close-activity", "Close activity timeline", "×")
      .on_click(() => setShared(selection, ""));
    const row = this.record;
    if (key !== this.key || !row) {
      return root.child(header.child(div().flex_1()).child(close))
        .child(div().text_color(t.muted).whitespace_normal().child(key !== this.key ?
          "Reading activity…" : "Activity unavailable. The child may have ended or its session may have closed."));
    }

    const task = row.kind === "task";
    const status = ["working", "idle", "done", "blocked"].includes(row.status) ? row.status : "unknown";
    const latest = task ? null : row.updates?.[row.updates.length - 1];
    const items = events(t, row);
    const count = Math.max(1, Math.floor(this.width / 160));
    const pages = Math.ceil(items.length / count);
    const page = Math.max(0, Math.min(this.page, pages - 1));
    const end = items.length - page * count;
    const start = Math.max(0, end - count);
    const compact = this.width < 840;
    if (!compact) header.child(div().text_color(t.muted).child(task ? "Background process" : "Codex subagent"));
    header.child(div().font_semibold().min_w(0).max_w(240).truncate().child(row.name))
      .child(div().size(7).flex_none().rounded_full().bg(t[status] || t.muted))
      .child(div().flex_none().text_color(t[status] || t.muted).child(status))
      .child(div().flex_1());
    if (!compact && !task) {
      header.child(div().id("activity-counts").text_color(t.muted).text_size(11)
        .tooltip("Counts cover the latest 2 MB of activity. A request does not confirm success.")
        .child(row.runs + (row.runs === 1 ? " run start" : " run starts") + "   ·   " +
          row.tools + (row.tools === 1 ? " tool request" : " tool requests")));
    }
    if (!compact) header.child(div().text_size(11).text_color(t.muted).child("Local time"));
    if (pages > 1) {
      header.child(button(t, "activity-earlier", "Earlier events", "‹", page + 1 < pages)
        .when(page + 1 < pages, el => el.on_click((_e, cx) => { this.page = page + 1; cx.notify(); })))
        .child(div().text_size(11).text_color(t.muted).child((start + 1) + "–" + end + " of " + items.length))
        .child(button(t, "activity-later", "Later events", "›", page > 0)
          .when(page > 0, el => el.on_click((_e, cx) => { this.page = page - 1; cx.notify(); })));
    }
    root.child(header.child(close));

    const summary = latest ? [latest.stage, latest.title, latest.file,
      Number.isSafeInteger(latest.tests) ? latest.tests + " tests passed" : ""].filter(Boolean).join("   ·   ")
      : task ? "Live process metadata only. Command text and output stay private." : "No public work update yet.";
    root.child(div().id("activity-assignment").h(24).flex_none().text_color(t.muted).truncate()
      .tooltip(summary).child(summary));
    const rail = h_flex().id("activity-rail").flex_1().min_h(0).items_center().bg(t.surface).rounded(9)
      .on_size_change((size, cx) => {
        const width = Math.round(size.width / Number(settings().zoom));
        if (width > 0 && width !== this.width) { this.width = width; cx.notify(); }
      });
    if (!items.length) rail.child(div().pl(14).text_color(t.muted).child("No recent events"));
    for (let i = start; i < end; i++) {
      const item = items[i];
      const time = clock(item.at);
      const label = [time, item.title, item.note].filter(Boolean).join(" · ");
      const dot = h_flex().items_center().h(16)
        .child(div().w(14).h(2).bg(i === 0 ? t.surface : t.border))
        .child(div().size(9).rounded_full().bg(item.color))
        .child(div().flex_1().h(2).bg(i + 1 === items.length ? t.surface : t.border));
      rail.child(v_flex().id("activity-event-" + i).flex_1().min_w(0)
        .accessibility_label(label).tooltip(label)
        .child(div().px(14).text_size(11).text_color(t.muted).child(time))
        .child(dot)
        .child(div().px(14).font_semibold().truncate().child(item.title))
        .child(div().px(14).h(16).text_size(11).text_color(t.muted).truncate().child(item.note)));
    }
    return root.child(rail);
  }
}
