import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, appHome, checking, home, layout, notify, panes, props, readTextFile, run, setShared, shared, spaces, terminals, theme } from "herdr";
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
  /** @param {unknown} _props @param {import("gpui-kit").AsyncContext} cx */
  init(_props, cx) {
    if (checking()) return;
    /** @param {import("gpui-kit").AsyncContext} tick */
    const load = tick => {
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

  /** @param {string} name @param {string} mod */
  openView(name, mod) {
    const current = spaces().find(s => s.active);
    const local = mod !== "clay-board";
    if (local && current?.machine) {
      notify({ title: "Select a local space to open " + name });
      return;
    }
    const existing = current?.tabs.find(tab => tab.panes === 1 && (local || tab.name === name)
      && panes().some(p => p.tab === tab.id && p.mod === mod));
    if (existing) {
      run("tab.select", { id: existing.id });
      return;
    }
    const key = [current?.id, mod, name].join("/");
    if (this.pending === key && Date.now() < this.until) return;
    this.pending = key;
    this.until = Date.now() + 1000;
    const part = name === "Epics" ? "Goals" : name;
    run("tab.new", local ? { name, mod } : { name, mod, props: { part } });
  }

  render() {
    const t = /** @type {Record<string, `#${string}`>} */ (theme());
    const all = spaces();
    const root = /** @type {{children?: {id: string, children?: {id: string, size?: {px?: number}}[], size?: {px?: number}}[]}} */ (layout());
    const workspace = root?.children?.find(c => c.id === "clay-workspace") ?? root;
    const width = workspace?.children?.find(c => c.id === "sidebar")?.size?.px ?? 536;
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
    const native = props()?.nativePreview;
    const views = native ? [["Company", "local-company"], ["Scenes", "local-scenes"], ["Gantt", "local-gantt"]]
      : [["Epics", "clay-board"], ["Gantt", "clay-board"]];
    const stack = width < 96;
    const compact = width < (native ? 340 : 220);
    const gap = narrow ? 3 : 7;
    const rowHeight = 60;
    const actionHeight = stack ? (rowHeight + gap) / views.length - gap : rowHeight;
    const navigation = (stack ? v_flex() : h_flex()).h(rowHeight).flex_none().gap(gap);
    for (const [name, mod] of views) {
      const key = name.toLowerCase();
      const icon = name === "Epics" ? "company" : key;
      const selected = all.find(s => s.active)?.tabs.some(tab => tab.active && tab.panes === 1
        && (native || tab.name === name) && panes().some(p => p.tab === tab.id && p.mod === mod));
      const action = (width < 440 ? v_flex() : h_flex()).id("open-" + key).role("button")
        .accessibility_label(name).aria_selected(!!selected).tooltip("Open or focus " + name)
        .cursor_pointer().h(actionHeight).min_w(0).rounded(stack ? 5 : 9).items_center().justify_center()
        .when(stack, el => el.w_full()).when(!stack, el => el.flex_1())
        .gap(width < 440 ? 2 : 8).bg(selected ? t.selected : t.surface).text_color(t.foreground)
        .hover(s => s.bg(t.hover)).on_click(() => this.openView(name, mod))
        .child(svg("mods/clay-spaces/" + icon + ".svg").size(stack ? 14 : 19).text_color(t.accent))
        .when(!compact, el => el.child(div().text_size(width < 440 ? 12 : 14).font_semibold().child(name)));
      navigation.child(action);
    }
    return v_flex().size_full().bg(t.chrome).justify_center().px(narrow ? 2 : 12).gap(8)
      .text_size(12.5).text_color(t.foreground)
      .child(navigation)
      .child(h_flex().items_center().gap(narrow ? 1 : 4)
        .child(h_flex().flex_1().min_w(0).bg(t.surface).rounded(9).p(3).gap(3).children(buttons))
        .child(toggle));
  }
}
