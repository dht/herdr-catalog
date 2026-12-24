import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, appHome, checking, exec, home, layout, panes, readTextFile, run, setShared, shared, spaces, terminals, theme, window } from "herdr";
import { choices, destination, localWork } from "./spaces.js";

const completedKey = "clay.showCompleted";
function showCompleted() {
  const value = shared(completedKey);
  if (typeof value === "boolean") return value;
  try { return localStorage.getItem(completedKey) !== "false"; }
  catch { return true; }
}

export default class ClaySpaces extends View {
  config = {};
  reading = false;
  count = "…";
  counting = false;

  /** @param {import("gpui-kit").AsyncContext} cx */
  refreshCount(cx) {
    if (this.counting || window()?.visible === false) return;
    this.counting = true;
    cx.spawn(async ctx => {
      let next = "!";
      try {
        const result = await exec("/usr/bin/python3", ["-I", "-B", appHome() + "/clay-data/inbox/native.py", "count"], { timeout: 4000 });
        const n = JSON.parse(result.stdout);
        if (result.code === 0 && Number.isSafeInteger(n) && n >= 0) next = String(n);
      } catch { /* The Inbox tab offers a retry and setup guidance. */ }
      finally { this.counting = false; }
      if (next !== this.count) { this.count = next; ctx.notify(); }
    });
  }

  /** @param {unknown} _props @param {import("gpui-kit").AsyncContext} cx */
  init(_props, cx) {
    if (checking()) return;
    /** @param {import("gpui-kit").AsyncContext} tick */
    const load = tick => {
      this.refreshCount(tick);
      if (this.reading) return;
      this.reading = true;
      tick.spawn(async ctx => {
        try {
          const text = await readTextFile(appHome() + "/clay-data/workspace.local.json");
          const next = JSON.parse(text || "{}");
          if (JSON.stringify(next) !== JSON.stringify(this.config)) {
            this.config = next;
            ctx.notify();
          }
        } catch { /* Keep the last readable configuration during an edit. */ }
        finally { this.reading = false; }
      });
    };
    load(cx);
    cx.timer.every(5000, load);
  }

  pending = "";
  until = 0;

  /** @param {string} name @param {string} folder */
  open(name, folder) {
    const action = destination(spaces(), name, folder);
    if (!action) return;
    const { command, args } = action;
    // A second click can arrive while Core is still creating the first tab.
    if (command === "space.new") {
      if (this.pending === name && Date.now() < this.until) return;
      this.pending = name;
      this.until = Date.now() + 1500;
    }
    run(command, args);
  }

  /** @param {"Inbox" | "Gantt"} part */
  openBoard(part) {
    const current = spaces().find(s => s.active);
    const existing = current?.tabs.find(tab => (tab.name === part || (part === "Inbox" && tab.name === "Attention"))
      && tab.panes === 1 && panes().some(p => p.tab === tab.id && p.mod === "clay-board"));
    if (existing) run("tab.select", { id: existing.id });
    else run("tab.new", { name: part, mod: "clay-board", props: { part } });
  }

  render() {
    const t = /** @type {Record<string, `#${string}`>} */ (theme());
    const all = spaces();
    const root = /** @type {{children?: {id: string, size?: {px?: number}}[]}} */ (layout());
    const width = root?.children?.find(c => c.id === "sidebar")?.size?.px ?? 536;
    const narrow = width < 185;
    const folder = home() + "/projects";
    const work = localWork(all, agents(), terminals(), this.config, home());
    const serialized = JSON.stringify(work);
    if (!checking() && shared("clay.work") !== serialized) setShared("clay.work", serialized);
    const visible = work.grouped ? all.map(s => ({ ...s, active: s.id === work.target })) : all;
    const buttons = choices(visible, folder, home(), work.tabs.length ? work.source : undefined).map(({ name, space, fixed, selected: active }) => {
      const purpose = fixed ? (name === "Life" ? "Personal projects and daily work" : "Tools and workflows")
        + " · ~/projects" : name + " · " + space.folder;
      return h_flex().id("space-" + (space?.id || name)).role("button").aria_selected(active)
        .accessibility_label(name).tooltip(purpose).cursor_pointer()
        .flex_1().min_w(0).h(30).items_center().justify_center().rounded(7).font_medium()
        .bg(active ? t.accent : t.surface).text_color(active ? t.accent_foreground : t.muted)
        .when(!active, el => el.hover(s => s.bg(t.hover).text_color(t.foreground)))
        .on_click(() => {
          if (fixed) this.open(name, folder);
          else if (!active) run("space.select", { id: space.id });
        }).truncate().child(narrow ? name[0] : name);
    });
    const shown = showCompleted();
    if (!checking() && shared(completedKey) !== shown) setShared(completedKey, shown);
    const toggle = h_flex().id("show-completed").role("button").aria_selected(shown)
      .accessibility_label("Show completed subagents").tooltip(shown ? "Hide completed subagents" : "Show completed subagents")
      .cursor_pointer().flex_none().size(narrow ? 22 : 30).items_center().justify_center().rounded(7)
      .hover(s => s.bg(t.hover)).on_click((_event, cx) => {
        const next = !showCompleted();
        try { localStorage.setItem(completedKey, String(next)); } catch { /* Session-only if storage is unavailable. */ }
        setShared(completedKey, next);
        cx.notify();
      })
      .child(h_flex().size(15).items_center().justify_center().rounded(4).border(1)
        .border_color(shown ? t.accent : t.muted).bg(shown ? t.accent : t.surface)
        .text_color(t.accent_foreground).text_size(12).font_semibold().child(shown ? "✓" : ""));
    const tip = this.count === "!" ? "Inbox unavailable · Check Node and the Clay link" : "Inbox · " + this.count + " pending";
    const stack = width < 80;
    const compact = width < 286;
    const gap = narrow ? 4 : 8;
    const rowHeight = 60;
    const actionHeight = stack ? (rowHeight - gap) / 2 : rowHeight;
    const actionWidth = compact ? 32 : 86;
    const available = width - (narrow ? 4 : 24) - (stack ? 0 : actionWidth + gap);
    const rail = available < 96;
    const count = available < 185 && Number(this.count) > 99 ? "99+" : this.count;
    const inbox = (rail && !stack ? v_flex() : h_flex()).id("open-inbox").role("button").accessibility_label(tip).tooltip(tip)
      .cursor_pointer().h(actionHeight).flex_1().min_w(0).rounded(11).items_center().justify_center()
      .px(rail ? 0 : available < 185 ? 6 : 12).gap(rail ? 3 : 9)
      .bg(t.surface).text_color(t.foreground).hover(s => s.bg(t.hover))
      .on_click(() => this.openBoard("Inbox"))
      .when(!stack || width >= 65, el => el.child(div().flex_none().text_size(rail ? 18 : 22).line_height("26px").child("📥")))
      .when(available >= 160, el => el.child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().font_semibold().text_size(17).line_height("21px").child("Inbox"))
        .when(available >= 238, col => col.child(div().text_size(11.5).line_height("16px")
          .text_color(t.muted).truncate().child("Decisions & overviews")))))
      .child(h_flex().id("inbox-count").flex_none().bg(t.raised).rounded_full()
        .h(rail ? 22 : 28).min_w(rail ? 25 : 30).px(rail ? 4 : 7)
        .items_center().justify_center()
        .child(div().text_center().line_height("18px").font_semibold().text_size(rail ? 11 : 13)
          .text_color(Number(this.count) > 0 ? t.accent : t.muted).child(count)));
    const gantt = h_flex().id("open-gantt").role("button").accessibility_label("Gantt")
      .tooltip("Open or focus the Gantt timeline").cursor_pointer().flex_none()
      .w(actionWidth).h(actionHeight).rounded(11).items_center().justify_center().gap(6)
      .bg(t.surface).text_color(t.foreground).hover(s => s.bg(t.hover))
      .child(svg("mods/clay-spaces/gantt.svg").size(17).text_color(t.accent))
      .when(!compact, el => el.child(div().font_medium().child("Gantt")))
      .on_click(() => this.openBoard("Gantt"));
    return v_flex().size_full().bg(t.chrome).justify_center().px(narrow ? 2 : 12).gap(8)
      .text_size(12.5).text_color(t.foreground)
      .child((stack ? v_flex() : h_flex()).h(rowHeight).flex_none().items_center().gap(gap)
        .child(inbox.when(stack, el => el.w_full())).child(gantt))
      .child(h_flex().items_center().gap(narrow ? 1 : 4)
        .child(h_flex().flex_1().min_w(0).bg(t.surface).rounded(9).p(3).gap(3).children(buttons))
        .child(toggle));
  }
}
