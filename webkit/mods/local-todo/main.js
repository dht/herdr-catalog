import { View, div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { checking, readTextFile, theme } from "herdr";
import { todoRows } from "./format.js";

// The profile builder resolves this beside the catalog checkout. Never use a
// filename from a tab, remote workspace or saved panel props.
const path = "__SCRATCHPAD_TODO__";

/** @typedef {import("gpui-kit").AsyncContext} Context */
export default class Todo extends View {
  /** @type {ReturnType<typeof todoRows>} */
  rows = [];
  /** @type {string|null} */
  source = null;
  unavailable = false;
  pending = false;
  closed = false;

  /** @param {unknown} _props @param {Context} cx */
  init(_props, cx) {
    this.search = InputState.new({placeholder:"Find a project, task or tag…"});
    this.search.on("change", (_event,ctx) => ctx.notify());
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(1500, ctx => this.refresh(ctx));
  }

  /** @param {Context} cx */
  refresh(cx) {
    if (this.pending || this.closed) return;
    this.pending = true;
    cx.spawn(async ctx => {
      let text = null;
      try { text = await readTextFile(path); } catch { /* Retry on the next tick. */ }
      this.pending = false;
      if (this.closed) return;
      const failed = text === null;
      if (this.unavailable === failed && (failed || text === this.source)) return;
      this.unavailable = failed;
      if (text !== null) {
        this.source = text;
        this.rows = todoRows(text);
      }
      ctx.notify();
    });
  }

  async close() { this.closed = true; }

  render() {
    const t = /** @type {Record<string, `#${string}`>} */ (theme());
    const query = this.search.value().trim().toLowerCase();
    const open = this.rows.filter(r => r.kind === "open").length;
    const body = v_flex().id("todo-document").flex_1().min_h(0).overflow_y_scrollbar().mode("hover").px(22).pb(22);
    let heading, showProject = false, showNotes = false, count = 0;
    for (const row of this.rows) {
      const matches = row.text.toLowerCase().includes(query);
      if (row.kind === "heading") {
        heading = row;
        showProject = matches;
        showNotes = false;
        continue;
      }
      if (row.kind !== "note") showNotes = matches || showProject;
      if (!matches && !showProject && !showNotes) continue;
      if (heading) {
        body.child(div().flex_none().mt(16).mb(6).font_semibold().text_size(16)
          .text_color(heading.blocked ? t.blocked : t.accent).child(heading.text));
        heading = null;
      }
      count++;
      if (row.kind === "note") {
        body.child(div().flex_none().pl(24).pb(4).whitespace_normal().text_size(12).text_color(t.muted).child(row.text));
      } else {
        const ink = row.kind === "done" ? t.done : row.kind === "cancelled" ? t.muted : row.blocked ? t.blocked : t.accent;
        body.child(h_flex().w_full().flex_none().py(4)
          .child(div().w(24).flex_none().text_color(ink).child(row.mark))
          .child(div().flex_1().min_w(0).whitespace_normal().text_color(row.kind === "open" ? t.foreground : t.muted).child(row.text)));
      }
    }
    if (!count) body.child(div().py(18).text_color(t.muted).child(this.unavailable ? "Retrying…" :
      this.source === null ? "Loading…" : query ? "No matching tasks" : "No tasks yet"));
    return v_flex().id("main-todo").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
      .child(h_flex().flex_none().items_center().px(20).py(12).gap(12).bg(t.chrome)
        .child(div().font_semibold().text_size(16).child("Main TODO"))
        .child(div().text_color(t.muted).child(open+" open"))
        .child(Input.new(this.search).flex_1().min_w(0).h(28).rounded(6).px(8).bg(t.input))
        .child(div().id("todo-refresh").role("button").accessibility_label("Reload Main TODO").cursor_pointer()
          .text_color(this.unavailable ? t.blocked : t.muted).tooltip("Reload Scratchpad/TODO")
          .child(this.unavailable ? "Offline ↻" : this.source === null ? "Loading" : "Live ↻")
          .on_click((_e,cx) => this.refresh(cx))))
      .when(this.unavailable, el => el.child(div().px(20).py(6).text_color(t.blocked)
        .child(this.source === null ? "Cannot read Scratchpad/TODO" : "Showing the last saved copy. Retrying…")))
      .child(body);
  }
}
