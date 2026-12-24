import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, exec, shared, setShared } from "herdr";

/** @typedef {Record<string, `#${string}`>} Palette */
const selection = "clay.agent.preview";

/** @param {number} at */
function clock(at) {
  const d = new Date(at);
  const two = (/** @type {number} */ n) => String(n).padStart(2, "0");
  return [two(d.getHours()), two(d.getMinutes()), two(d.getSeconds())].join(":");
}

/** @param {Palette} t @param {string} text */
function caption(t, text) {
  return div().font_semibold().text_color(t.muted).text_size(11).child(text);
}

/** @param {Palette} t @param {string} title @param {number} count */
function metric(t, title, count) {
  return v_flex().flex_1().min_w(0).p(10).gap(3).rounded(9).bg(t.surface)
    .child(div().text_size(19).font_semibold().child(String(count)))
    .child(caption(t, title));
}

export class Details {
  key = "";
  next = 0;
  busy = false;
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
    const root = v_flex().id("child-activity").size_full().min_h(0).bg(t.chrome)
      .text_color(t.foreground).text_size(12.5)
      .child(h_flex().h(46).px(12).flex_none().items_center().gap(6)
        .child(div().font_semibold().text_size(14).flex_1().child("Activity"))
        .child(h_flex().id("close-activity").role("button").accessibility_label("Close activity and return to Epics")
          .h(28).items_center().rounded(6).px(8).text_color(t.muted).cursor_pointer()
          .hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => setShared(selection, "")).child("Epics   ×")));
    const list = v_flex().id("activity-scroll").flex_1().min_h(0).gap(10).px(12).pb(14).overflow_y_scrollbar().mode("hover");
    const row = this.record;
    if (key !== this.key || !row) {
      list.child(div().text_color(t.muted).whitespace_normal().child(key !== this.key ?
        "Reading activity…" : "Activity unavailable. The child may have ended or its session may have closed."));
      return root.child(list);
    }

    const task = row.kind === "task";
    const status = ["working", "idle", "done", "blocked"].includes(row.status) ? row.status : "unknown";
    const title = task ? "Background process" : "Codex subagent";
    const elapsed = Math.max(0, Math.floor((Date.now() - row.created) / 60000));
    const age = elapsed < 1 ? "just now" : elapsed < 60 ? elapsed + "m ago" :
      elapsed < 1440 ? Math.floor(elapsed / 60) + "h ago" : Math.floor(elapsed / 1440) + "d ago";
    list.child(v_flex().flex_none().p(12).gap(6).rounded(10).bg(t.surface)
      .child(caption(t, title))
      .child(div().font_semibold().text_size(20).truncate().child(row.name))
      .child(h_flex().gap(6).items_center()
        .child(div().size(8).rounded_full().bg(t[status] || t.muted))
        .child(div().text_color(t.foreground).child(status))
        .when(row.created > 0, el => el.child(div().text_color(t.muted).child("· " + (task ? "Observed " : "Created ") + age)))));
    if (!task) {
      const reports = (row.updates ?? []).slice(-5).reverse();
      list.child(caption(t, "REPORTED WORK"));
      if (!reports.length) list.child(div().text_color(t.muted).whitespace_normal().child("No public work update yet."));
      for (const update of reports.slice(0, 3)) {
        const card = v_flex().flex_none().p(10).gap(5).rounded(8).bg(t.surface)
          .child(h_flex().items_center().gap(6)
            .child(div().flex_1().font_medium().text_color(t.accent).child(update.stage))
            .child(div().text_color(t.muted).text_size(11).child(clock(update.at))))
          .child(div().whitespace_normal().font_medium().child(update.title));
        if (update.file) card.child(div().text_size(11).text_color(t.muted).truncate().child("Scope · " + update.file));
        if (Number.isSafeInteger(update.tests)) card.child(div().text_color(t.foreground).child(update.tests + " tests passed"));
        list.child(card);
      }
      list.child(h_flex().gap(8).flex_none().child(metric(t, "Run starts", row.runs)).child(metric(t, "Tool requests", row.tools)));
    }
    list.child(caption(t, "RECENT ACTIVITY  ·  LOCAL TIME"));
    for (const event of row.timeline.slice(-12).reverse()) {
      list.child(h_flex().items_center().flex_none().gap(8)
        .child(div().w(52).text_size(11).text_color(t.muted).child(clock(event.at)))
        .child(div().size(5).rounded_full().bg(t.accent))
        .child(div().flex_1().min_w(0).truncate().child(event.label))
        .when(event.count > 1, el => el.child(div().text_color(t.muted).child("×" + event.count))));
    }
    if (!row.timeline.length) list.child(div().text_color(t.muted).child("No recent events"));
    list.child(div().text_size(11).text_color(t.muted).whitespace_normal()
      .child(task ? "Live process metadata only. Command text and output stay private."
        : "Counts cover the latest 2 MB of activity. Run starts and tool requests do not confirm success."));
    return root.child(list);
  }
}
