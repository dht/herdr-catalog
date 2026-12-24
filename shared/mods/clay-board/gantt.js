import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Scrollbar } from "gpui-base";
import { dateLabel, jumpYear, schedule, weekWindow } from "./schedule.js";

/** @typedef {Record<string, `#${string}`>} Palette */
/** @typedef {ReturnType<typeof schedule>} Plan */
/** @typedef {Plan["projects"][number]["efforts"][number]["tickets"][number]} Row */

/** @param {Palette} t @param {string} status */
function phaseColor(t, status) {
  return status === "done" ? t.done : status === "active" ? t.working : status === "blocked" ? t.blocked : t.border;
}

/** @param {Palette} t @param {import("./board.js").State} data
 * @param {{folded: Set<string>, selection: string, filter: string, focus?: number, fit?: boolean}} ui */
export function gantt(t, data, ui) {
  const plan = schedule(data, ui.filter);
  const {start, end, total, current, bands, dated, fit} = weekWindow(plan, ui);
  /** @param {number} target @param {import("gpui-kit").Context} cx */
  const move = (target, cx) => { ui.focus = target; ui.fit = false; cx.notify(); };
  /** @param {number} days */
  const width = days => /** @type {`${number}%`} */ (`${100 * days / total}%`);
  const left = "36%";
  const body = v_flex().flex_1().min_h(0).gap(6);
  const controls = h_flex().flex_wrap().gap(4).flex_none().items_center();
  for (const [key, name] of [["all", "All"], ["remaining", "Unfinished"], ["blocked", "Blocked"]]) {
    controls.child(div().id("filter-" + key).role("button").aria_selected(ui.filter === key).px(7).py(5)
      .rounded(5).text_size(12).cursor_pointer().child(name).hover(s => s.bg(t.hover))
      .when(ui.filter === key, el => el.bg(t.selected))
      .on_click((_e, cx) => { ui.filter = key; ui.folded.clear(); cx.notify(); }));
  }
  controls.child(div().w(1).h(16).bg(t.border).mx(3))
    .child(div().id("week-today").role("button").cursor_pointer().px(7).py(5).rounded(5).text_size(12)
      .child("Today").hover(s => s.bg(t.hover)).on_click((_e,cx) => move(undefined, cx)))
    .child(div().id("week-fit").role("button").aria_selected(fit).px(7).py(5).rounded(5).text_size(12)
      .child("Fit to work").when(fit, el => el.bg(t.selected)).when(!dated, el => el.text_color(t.dim))
      .when(dated, el => el.cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e,cx) => { ui.fit = true; ui.focus = undefined; cx.notify(); })));
  body.child(controls.child(div().flex_1()).child(div().id("gantt-web").role("button").cursor_pointer()
    .text_size(12).text_color(t.accent).accessibility_label("Open full timeline in browser").child("Full timeline ↗").tooltip("Open in browser · requires pnpm dev")
    .on_click((_e, cx) => cx.open_url("http://localhost:5173/?view=gantt"))));
  body.child(div().text_size(11.5).text_color(t.muted).whitespace_normal()
    .child("Estimated from first appearance · 1 calendar day per phase · status is current"));
  /** @param {string} id @param {string} label @param {string} arrow @param {number} target */
  const nav = (id, label, arrow, target) => h_flex().id("week-" + id).role("button")
    .accessibility_label(label).tooltip(label).size(23).items_center().justify_center().rounded(5)
    .cursor_pointer().hover(s => s.bg(t.hover)).child(arrow)
    .on_click((_e, cx) => move(target, cx));
  const row = h_flex().h(28).flex_none().items_center().text_size(11.5);
  row.child(h_flex().w(left).gap(2).items_center()
    .child(nav("previous-year", "Previous ISO year", "«", jumpYear(current, -1)))
    .child(nav("previous", "Previous week", "←", current.start - 7))
    .child(div().id("week-focus").text_center().min_w(0).truncate().font_medium()
      .child(current.label + " · " + current.year))
    .child(nav("next", "Next week", "→", current.end))
    .child(nav("next-year", "Next ISO year", "»", jumpYear(current, 1))));
  const dates = h_flex().h(24).items_center().flex_none().text_color(t.dim).text_size(11)
    .child(div().w(left).child("Epics / efforts / tickets"));
  const axis = h_flex().flex_1().min_w(0);
  const headings = h_flex().flex_1().min_w(0);
  for (const band of bands) {
    const active = current.start === band.start;
    const label = band.label + " · " + band.year + " · " + dateLabel(band.start) + " – " + dateLabel(band.end - 1);
    const span = width(band.end - band.start);
    headings.child(h_flex().id("week-band-" + band.start).role("button").aria_selected(active).accessibility_label(label)
      .w(span).h(26).px(1).cursor_pointer().tooltip(label)
      .child(h_flex().w_full().h(26).rounded(5).justify_center().items_center()
        .bg(active ? t.selected : t.surface).text_color(active ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).child(div().truncate().child(band.label + (band.grouped ? "+" : ""))))
      .on_click((_e, cx) => move(band.start, cx)));
    axis.child(div().id("monday-" + band.start).w(span).text_center().truncate()
      .tooltip(label).child(dateLabel(band.start)));
  }
  // Keep the native thumb beside the last phase, with both headers aligned.
  const gutter = 14;
  body.child(row.pr(gutter).child(headings));
  body.child(dates.pr(gutter).child(axis));
  const list = v_flex().id("gantt-list").size_full().min_h(0).pr(gutter).overflow_y_scroll();
  /** @param {{id:string, start:number, end:number}} item @param {string} title @param {number} depth @param {Row} [ticket] */
  function add(item, title, depth, ticket) {
    const selected = ticket && ui.selection === item.id;
    const collapsed = ui.folded.has(item.id);
    const row = h_flex().id("timeline-" + item.id).h(depth === 0 ? 38 : 30).items_center().flex_none()
      .role("button").accessibility_label(title).rounded(5).cursor_pointer().hover(s => s.bg(t.hover))
      .when(depth === 0, el => el.bg(t.surface).font_semibold())
      .when(!!selected, el => el.bg(t.selected))
      .on_click((_e, cx) => {
        if (ticket) ui.selection = selected ? "" : item.id;
        else if (collapsed) ui.folded.delete(item.id);
        else ui.folded.add(item.id);
        cx.notify();
      });
    const info = Number.isFinite(item.start) ? " · Est. " + dateLabel(item.start) + " – " + dateLabel(item.end - 1) : "";
    row.child(h_flex().w(left).pl(5 + depth * 12).pr(8).gap(5).items_center().text_size(depth === 0 ? 13 : 12)
      .tooltip(title + info)
      .when(!ticket, el => el.child(svg("mods/files/chevron-" + (collapsed ? "right" : "down") + ".svg")
        .size(12).flex_none().text_color(t.muted)))
      .child(div().min_w(0).truncate().child(title)));
    const timeline = h_flex().relative().flex_1().min_w(0).h(26).items_center().overflow_hidden()
      .child(div().absolute().top(0).bottom(0).left(width(current.start - start)).w(width(7))
        .bg(t.accent).opacity(0.10));
    const from = Math.max(item.start, start);
    const until = Math.min(item.end, end);
    if (!Number.isFinite(item.start)) {
      timeline.child(div().text_size(11).text_color(t.dim).child("Unscheduled"));
    } else if (from < until) {
      if (from > start) timeline.child(div().w(width(from - start)));
      if (ticket) {
        for (const phase of ticket.phases.slice(from - item.start, until - item.start)) {
          timeline.child(div().w(width(1)).overflow_hidden().when(total < 140, el => el.px(1))
            .child(div().h(15).rounded(3).bg(phaseColor(t, phase.status)))
            .tooltip(phase.name + " · " + phase.status + " · Est. " + dateLabel(phase.at)));
        }
      } else timeline.child(div().h(depth ? 4 : 7).rounded(4).bg(depth ? t.muted : t.accent)
        .w(width(until - from)));
    }
    list.child(row.child(timeline));
    if (ticket && selected) {
      list.child(v_flex().flex_none().gap(5).px(12).py(8).text_size(12).text_color(t.muted)
        .child(div().text_color(t.foreground).whitespace_normal().child(title + info + " · " + ticket.status))
        .child(div().whitespace_normal().child(ticket.phases.map(p => (p.status === "done" ? "✓ " : p.status === "blocked" ? "! " : p.status === "active" ? "● " : "") + p.name).join("  ›  ")))
        .child(div().whitespace_normal().child("Next · " + ticket.next))
        .child(div().whitespace_normal().child("Done when · " + ticket.doneWhen)));
    }
  }
  for (const project of plan.projects) {
    add(project, [project.emoji, project.codename || project.title, project.kind].filter(Boolean).join("  "), 0);
    if (ui.folded.has(project.id)) continue;
    for (const effort of project.efforts) {
      add(effort, effort.title, 1);
      if (!ui.folded.has(effort.id)) for (const row of effort.tickets) add(row, row.title, 2, row);
    }
  }
  if (!plan.projects.length) list.child("No matching work");
  body.child(v_flex().relative().flex_1().min_h(0)
    .child(list)
    .child(Scrollbar.vertical("gantt-list").absolute().inset_0().mode("always")));
  const key = h_flex().flex_none().gap(8).items_center().text_size(11).text_color(t.muted);
  for (const status of ["done", "active", "blocked", "open"]) {
    key.child(div().size(8).rounded(2).bg(phaseColor(t, status))).child(status);
  }
  return body.child(key);
}
