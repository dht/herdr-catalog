import { div } from "gpui-kit";
import { Textarea, TextareaState, h_flex, v_flex, h_resizable, resizable_panel } from "gpui-base";
import { appHome, checking, exec, writeTextFile, window } from "herdr";

/** @typedef {Record<string, `#${string}`>} Palette */
/** @typedef {import("gpui-kit").AsyncContext} Async */
/** @typedef {{id:string, revision:string, title:string, asker:string, context:string, createdAt:string, ticket?:string,
 * kind:"approval"|"choice"|"text", options?:string[], suggestion?:string, status:string,
 * evidence?:{metrics?:{label:string,value:string}[], chart?:{label:string,value:number}[]}}} Request */

/** @param {string[]} argv */
async function invoke(argv) {
  const result = await exec("/usr/bin/python3", ["-I", "-B", appHome() + "/clay-data/inbox/native.py", ...argv], { timeout: 6000 });
  if (result.code !== 0) throw Error("Inbox command failed");
  return JSON.parse(result.stdout);
}

/** @param {Palette} t @param {string} id @param {string} label */
function button(t, id, label) {
  return h_flex().id(id).role("button").tab_stop(true).accessibility_label(label).cursor_pointer().flex_none()
    .items_center().justify_center().rounded(7).px(11).py(8).text_size(12.5).font_medium()
    .bg(t.surface).text_color(t.foreground).hover(s => s.bg(t.hover)).child(label);
}

/** Render comparable signed values on a shared zero axis. Each value also
 * appears as text, so the bars are optional information.
 * @param {Palette} t @param {Request} item */
function evidence(t, item) {
  const { metrics = [], chart = [] } = item.evidence ?? {};
  const group = v_flex().gap(12).rounded(12).p(14).bg(t.surface).text_size(12);
  if (metrics.length) {
    const strip = h_flex().flex_wrap().gap(8);
    for (const metric of metrics) strip.child(v_flex().min_w(104).flex_1().rounded(8).p(10).gap(5)
      .bg(t.background).whitespace_normal()
      .child(div().text_color(t.muted).child(metric.label))
      .child(div().font_semibold().text_size(16).child(metric.value)));
    group.child(strip);
  }
  if (chart.length) {
    const scale = Math.max(...chart.map(p => Math.abs(p.value))) || 1;
    const values = chart.map(point => point.value / scale);
    const lo = Math.min(0, ...values), hi = Math.max(0, ...values);
    const span = hi - lo || 1;
    const axis = -lo / span * 100;
    const plot = v_flex().gap(10).id("chart-" + item.id);
    chart.forEach(({ label, value }, i) => {
      const width = Math.min(100, Math.abs(values[i]) / span * 100);
      const left = Math.max(0, axis - (value < 0 ? width : 0));
      plot.child(v_flex().gap(5)
        .child(h_flex().gap(8)
          .child(div().flex_1().min_w(0).whitespace_normal().text_color(t.muted).child(label))
          .child(div().font_medium().child(String(value))))
        .child(div().relative().h(8).rounded(4).bg(t.background).overflow_hidden()
          .when(value !== 0, el => el.child(div().absolute().top(0).bottom(0)
            .left(`${left}%`).w(`${width}%`).rounded(4).bg(value < 0 ? t.blocked : t.accent)))
          .when(axis > 0 && axis < 100, el => el.child(div().absolute().top(0).bottom(0)
            .left(`${axis}%`).w(1).bg(t.muted)))));
    });
    group.child(plot);
  }
  return group;
}

/** @param {Request} item @param {string} answer */
async function submitText(item, answer) {
  const { nonce, path } = await invoke(["native-stage", item.id, item.revision]);
  try {
    await writeTextFile(path, JSON.stringify({ answer }), null);
    return await invoke(["native-resolve", item.id, item.revision, nonce]);
  } catch (error) {
    // The helper unlinks on resolve. Also clean up after a failed host call.
    await invoke(["native-clean", item.id, item.revision, nonce]).catch(() => {});
    throw error;
  }
}

export class Inbox {
  /** @type {Request[]} */
  rows = [];
  selected = "";
  choice = -1;
  loading = false;
  saving = false;
  ready = false;
  error = "";
  notice = "";
  generation = 0;
  paneWidth = 0;
  /** @type {Map<string, import("gpui-base").TextareaState>} */
  drafts = new Map();
  /** @type {import("gpui-kit").FocusHandle} */
  handle;
  review = "";
  focused = false;

  /** @param {Async} cx */
  init(cx) {
    this.handle = cx.focus_handle();
    this.load(cx);
    cx.timer.every(5000, tick => {
      if (window()?.visible !== false) this.load(tick);
    });
  }

  /** @param {Request} item */
  select(item) {
    this.selected = item?.id ?? "";
    this.choice = -1;
    this.review = "";
    this.focused = false;
    if (item?.kind !== "text" || this.drafts.has(item.revision)) return;
    const editor = TextareaState.new({ placeholder: item.suggestion || "Write a reply…", rows: 5 });
    this.drafts.set(item.revision, editor);
    editor.on("change", (_event, cx) => {
      if (!this.current(item)) return;
      this.review = "";
      this.notice = "";
      cx.notify();
    });
    editor.on("focus", (_e, cx) => { if (this.current(item)) { this.focused = true; cx.notify(); } });
    editor.on("blur", (_e, cx) => { if (this.current(item)) { this.focused = false; cx.notify(); } });
  }

  /** @param {Request} item */
  current(item) {
    return item.id === this.selected && this.rows.some(r => r.id === item.id && r.revision === item.revision);
  }

  /** @param {Async} cx */
  load(cx) {
    if (checking() || this.loading || this.saving) return;
    const stamp = ++this.generation;
    this.loading = true;
    cx.spawn(async ctx => {
      try {
        const rows = await invoke(["native-list"]);
        if (stamp !== this.generation) return;
        if (!Array.isArray(rows) || rows.some(r => r.status !== "pending" || !r.revision)) throw Error();
        if (this.ready && !this.error && JSON.stringify(rows) === JSON.stringify(this.rows)) return;
        const previous = this.rows.find(r => r.id === this.selected);
        this.rows = rows;
        for (const [revision, draft] of this.drafts) {
          if (this.rows.some(r => r.revision === revision)) continue;
          this.drafts.delete(revision);
          draft.release();
        }
        if (!previous || !this.current(previous)) {
          this.select(this.rows.find(r => r.id === this.selected) ?? this.rows[0]);
          if (previous) this.notice = "The request changed. Review the latest details.";
        }
        this.ready = true;
        this.error = "";
        ctx.notify();
      } catch {
        if (stamp !== this.generation) return;
        this.error = "Inbox unavailable. Check Node, dependencies and the Clay data link, then refresh.";
        ctx.notify();
      } finally {
        if (stamp === this.generation) this.loading = false;
      }
    });
  }

  /** @param {Request} item @param {string} reply @param {Async} cx */
  respond(item, reply, cx) {
    if (checking() || this.error || this.saving || !this.current(item)) return;
    const options = item.kind === "approval" ? ["approve","reject"] : item.options;
    const index = this.choice;
    if (item.kind === "text") {
      if (!reply.trim() || reply !== this.review || reply !== this.drafts.get(item.revision)?.value()) return;
    } else if (!reply || options?.[index] !== reply) return;
    ++this.generation;
    this.loading = false;
    this.saving = true;
    this.notice = "";
    cx.notify();
    cx.spawn(async ctx => {
      try {
        const saved = item.kind === "text" ? await submitText(item, reply)
          : await invoke(["native-resolve", item.id, item.revision, String(index)]);
        if (saved.id !== item.id || saved.answer !== reply) throw Error();
        this.rows = this.rows.filter(r => r.id !== item.id);
        this.drafts.get(item.revision)?.release();
        this.drafts.delete(item.revision);
        this.select(this.rows[0]);
        this.notice = "Reply recorded locally.";
      } catch {
        this.review = "";
        this.choice = -1;
        this.notice = "Could not confirm the reply. Check the latest requests before retrying.";
      } finally {
        this.saving = false;
        this.load(ctx);
        ctx.notify();
      }
    });
  }

  /** @param {Palette} t @param {Request} item */
  textForm(t, item) {
    const editor = this.drafts.get(item.revision);
    const value = editor.value();
    const length = Array.from(value).length;
    const valid = !!value.trim() && length <= 4000 && !this.error && !this.saving;
    /** @param {Async} cx */
    const review = cx => {
      if (!valid || !this.current(item) || this.saving || this.error || editor.value() !== value) return;
      this.review = value;
      editor.blur();
      cx.notify();
    };
    // The hint never becomes a reply until an explicit review and confirmation.
    const suggested = item.suggestion;
    const available = !!suggested && !value && !this.saving && !this.error;
    /** @param {Async} cx */
    const accept = cx => {
      if (!suggested || !available || !this.current(item) || this.saving || this.error || this.review || editor.value()) return false;
      editor.set_value(suggested);
      editor.set_selected_range({start: suggested.length, end: suggested.length});
      editor.focus();
      cx.notify();
      return true;
    };
    const form = v_flex().gap(9).border_t(1).border_color(t.border).pt(15);
    if (this.review) {
      return form.child(div().text_size(12).text_color(t.muted).child("Review your reply"))
        .child(div().rounded(9).bg(t.surface).p(14).whitespace_normal().child(this.review))
        .child(button(t, "edit-" + item.id, "Edit reply").on_click((_e, cx) => {
          if (this.saving || !this.current(item)) return;
          this.review = "";
          cx.notify();
        }));
    }
    return form.child(h_flex().items_center().gap(10).text_size(12)
      .child(div().flex_1().text_color(t.muted).child("Your reply"))
      .child(div().text_color(length > 4000 ? t.blocked : t.muted).child(length + " / 4000")))
      .child(v_flex().id("editor-" + item.id).track_focus(this.handle)
        .on_key_down((event, cx) => {
          if (event.keystroke === "tab" && !event.is_held && accept(cx)) cx.stop_propagation();
          if (event.keystroke === "escape") { editor.blur(); cx.stop_propagation(); }
          if (event.keystroke === "cmd-enter" && !event.is_held) { review(cx); cx.stop_propagation(); }
        })
        .child(Textarea.new(editor).tab_stop(true)
          .accessibility_label(available ? "Your reply. Tab inserts the suggested reply." : "Your reply").h(140).w_full().p(12).rounded(9).border_1()
          .border_color(this.focused ? t.accent : t.input).bg(t.surface).text_color(t.foreground).text_size(14)))
      .when(available, el => el.child(h_flex().child(button(t, "suggestion-" + item.id, "Use suggestion  ·  Tab")
        .on_click((_e, cx) => { accept(cx); }))))
      .child(h_flex().gap(10).items_center()
        .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.muted)
          .child(length > 4000 ? "Shorten your reply to continue." : "Enter for a new line · ⌘ Enter to review"))
        .child(button(t, "review-" + item.id, "Review reply")
          .when(!valid, el => el.tab_stop(false).opacity(0.45)).on_click((_e, cx) => review(cx))));
  }

  /** @param {Palette} t @param {Request} item */
  detail(t, item) {
    const body = v_flex().id("inbox-detail-" + item.id).flex_1().min_w(0).min_h(0).p(22).gap(14)
      .overflow_y_scrollbar().mode("hover");
    const content = v_flex().flex_none().gap(14).whitespace_normal()
      .child(div().text_size(12).text_color(t.accent).child(item.asker + "   ·   " + item.kind))
      .child(div().text_size(21).font_medium().child(item.title))
      .when(!!item.ticket, el => el.child(div().text_size(12).text_color(t.muted).child("Ticket · " + item.ticket)))
      .child(div().text_size(14).child(item.context));
    if (item.evidence) content.child(evidence(t, item));
    const answers = item.kind === "approval" ? ["Approve", "Reject"] : item.options ?? [];
    if (item.kind === "text") content.child(this.textForm(t, item));
    else content.child(div().border_t(1).border_color(t.border).pt(15).text_size(12).text_color(t.muted)
      .child("Select a reply, then confirm."));
    answers.forEach((answer, i) => {
      const picked = this.choice === i;
      content.child(h_flex().id("answer-" + item.id + "-" + i).role("button").tab_stop(true).aria_selected(picked)
        .accessibility_label(answer).gap(9).items_center().p(12).rounded(9).cursor_pointer()
        .bg(picked ? t.selected : t.surface).hover(s => s.bg(t.hover))
        .child(div().size(13).rounded_full().border_1().border_color(picked ? t.accent : t.dim)
          .when(picked, el => el.bg(t.accent)))
        .child(div().flex_1().min_w(0).whitespace_normal().child(answer))
        .on_click((_e,cx) => {
          if (this.saving || this.error || !this.current(item)) return;
          this.choice = i;
          this.notice = "";
          cx.notify();
        }));
    });
    const reply = item.kind === "text" ? this.review
      : item.kind === "approval" ? ["approve","reject"][this.choice] : answers[this.choice];
    if (reply && !this.error) {
      content.child(button(t, "confirm-" + item.id, this.saving ? "Saving…" : "Confirm reply")
        .bg(t.accent).text_color(t.accent_foreground).hover(s => s.bg(t.accent).opacity(0.9))
        .on_click((_e,cx) => this.respond(item, reply, cx)));
    }
    return body.child(content);
  }

  /** @param {Palette} t @param {ReturnType<typeof div>} [examples] */
  render(t, examples) {
    const root = v_flex().size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13);
    const count = this.error ? "!" : this.ready ? String(this.rows.length) : "…";
    root.child(h_flex().flex_none().h(58).px(17).items_center().gap(10).border_b(1).border_color(t.border)
      .child(div().font_medium().text_size(19).child("Inbox"))
      .child(div().bg(t.selected).text_color(t.foreground).px(9).py(3).rounded_full().child(count))
      .child(div().flex_1())
      .child(button(t, "reload-inbox", "Refresh").on_click((_e,cx) => this.load(cx))));
    if (this.error || this.notice) root.child(div().flex_none().px(17).py(10).whitespace_normal()
      .text_color(this.error ? t.blocked : t.muted).child(this.error || this.notice));
    const list = v_flex().id("incoming").size_full().min_h(0).gap(6).p(10)
      .overflow_y_scrollbar().mode("hover").border_r(1).border_color(t.border).bg(t.chrome);
    list.child(div().flex_none().px(6).py(7).text_size(11.5).text_color(t.muted).child("Incoming"));
    for (const item of this.rows) {
      const selected = this.selected === item.id;
      list.child(v_flex().id("incoming-" + item.id).role("button").tab_stop(true).aria_selected(selected)
        .accessibility_label(item.title).cursor_pointer().flex_none().rounded(9).p(11).gap(5)
        .bg(selected ? t.selected : t.surface).hover(s => s.bg(t.hover))
        .child(div().truncate().text_size(11.5).text_color(t.muted).child(item.asker + " · " + item.createdAt.slice(0,10)))
        .child(div().font_medium().whitespace_normal().child(item.title))
        .child(div().truncate().text_size(12).text_color(t.muted).child(item.context))
        .on_click((_e,cx) => {
          if (this.saving || item.id === this.selected) return;
          this.select(item);
          this.notice = "";
          cx.notify();
        }));
    }
    if (examples) list.child(examples);
    const item = this.rows.find(r => r.id === this.selected);
    const detail = item ? this.detail(t, item) : v_flex().flex_1().p(24).gap(9).items_center().justify_center()
      .child(div().font_medium().text_size(17).child(this.error ? "Check the local Inbox" : this.ready ? "All caught up" : "Loading…"))
      .child(div().text_color(t.muted).whitespace_normal().child("New requests from your agents appear here."));
    const pane = h_flex().flex_1().min_h(0).on_size_change(({width}, cx) => {
      if (width === this.paneWidth) return;
      this.paneWidth = width;
      cx.notify();
    });
    if (this.paneWidth < 620) return root.child(pane.child(list.flex_none().w("32%")).child(detail));
    // GPUI remembers the user's divider position across repaints of this tab.
    return root.child(pane.child(h_resizable("clay-inbox-quarter").size_full()
      .child(resizable_panel().size(Math.max(180,Math.round(this.paneWidth/4))).size_range(180, 920).child(list))
      .child(resizable_panel().size_range(350).child(detail.size_full()))));
  }
}
