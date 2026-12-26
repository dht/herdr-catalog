import { View, div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { Connections } from "./connections.js";
import * as herdr from "herdr";
import { filters, parseCatalog, search } from "./library.js";

/** @typedef {Record<string,`#${string}`>} Palette */
/** @typedef {import("./library.js").Template} Template */
/** @typedef {import("gpui-kit").AsyncContext} Async */
// Only the WebKit host can arm a drag from a library row.
const { appHome, checking, readTextFile, theme, beginLibraryDrag } =
  /** @type {typeof herdr & {beginLibraryDrag?: (id: string) => void}} */ (herdr);
const path = "/mods/clay-library/catalog.json";
const preference = "clay.library.";

/** @param {string} name @returns {string[]} */
function load(name) {
  try {
    const ids = JSON.parse(localStorage.getItem(preference + name) || "[]");
    if (Array.isArray(ids)) return ids.filter(id => typeof id === "string").slice(0, 150);
  } catch { /* Local preferences are optional. */ }
  return [];
}

/** @param {string} name @param {string[]} ids */
function save(name, ids) {
  try { localStorage.setItem(preference + name, JSON.stringify(ids)); } catch { /* Session only. */ }
  return ids;
}

/** @param {Palette} t @param {string} id @param {string} label */
function action(t, id, label) {
  return h_flex().id("library-" + id).role("button").accessibility_label(label)
    .cursor_pointer().items_center().justify_center().rounded(6).flex_none()
    .text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground));
}

export default class Library extends View {
  /** @type {Template[]} */
  catalog = [];
  connections = new Connections();
  /** @type {string[]} */
  favorites = [];
  /** @type {string[]} */
  recent = [];
  filter = "all";
  selected = "";
  copied = "";
  copySequence = 0;
  loading = false;
  failed = false;

  /** @param {unknown} _props @param {Async} cx */
  init(_props, cx) {
    this.connections.init(cx);
    this.favorites = load("favorites");
    this.recent = load("recent");
    this.input = InputState.new({placeholder: "Search names or tags…"});
    this.input.on("change", (_e, ctx) => { this.reset(); ctx.notify(); });
    this.input.on("focus", (_e, ctx) => { this.focused = true; ctx.notify(); });
    this.input.on("blur", (_e, ctx) => { this.focused = false; ctx.notify(); });
    this.reload(cx);
  }

  reset() {
    this.selected = "";
    this.copied = "";
  }

  /** @param {Async} cx */
  reload(cx) {
    if (checking() || this.loading) return;
    this.loading = true;
    cx.spawn(async ctx => {
      try {
        this.catalog = parseCatalog(await readTextFile(appHome() + path));
        this.failed = false;
        this.reset();
      } catch {
        this.failed = true;
      }
      this.loading = false;
      ctx.notify();
    });
  }

  /** @param {Palette} t @param {Template} item @param {boolean} current */
  row(t, item, current) {
    const marked = this.favorites.includes(item.id);
    const label = (marked ? "Unstar " : "Star ") + item.name;
    const hint = beginLibraryDrag ? "Drag onto a site in Command Center · " :
      appHome?.().includes("herdr-webkit-lab") ? "Reopen Herdr WebKit to enable dragging · " : "";
    const color = item.kind === "role" ? t.working : item.kind === "workflow" ? t.done : t.accent;
    return h_flex().h(50).flex_none().items_center().pr(6).rounded(8).bg(current ? t.selected : t.surface)
      .child(action(t, "item-" + item.id, item.name).aria_selected(current)
        .flex_1().min_w(0).h_full().px(9).gap(9)
        .tooltip(hint + item.tags.join(" · "))
        .when(!!beginLibraryDrag, el => el.on_mouse_down("left", () => beginLibraryDrag?.(item.id)))
        .child(beginLibraryDrag ? div().text_color(color).text_size(16).child("⠿") : div().w(3).h(25).rounded(2).bg(color))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().text_color(t.foreground).font_semibold().truncate().child(item.name))
          .child(div().text_size(11).truncate().child(item.kind + "  ·  " + item.tags.join(" · "))))
        .on_click((_e, cx) => { this.selected = item.id; this.copied = ""; cx.notify(); }))
      .child(action(t, "star-" + item.id, label).tooltip(label).size(26).text_size(16)
        .text_color(marked ? t.blocked : t.muted).child(marked ? "★" : "☆")
        .on_click((_e, cx) => {
          const rest = this.favorites.filter(id => id !== item.id);
          this.favorites = save("favorites", marked ? rest : [item.id, ...rest].slice(0, 150));
          this.selected = item.id;
          cx.notify();
        }));
  }

  /** @param {Palette} t @param {Template} item */
  preview(t, item) {
    const copied = this.copied === item.id;
    return v_flex().h(194).flex_none().p(10).gap(6).rounded(10).bg(t.surface)
      .child(div().text_size(11).font_medium().text_color(t.accent).child("Brief template"))
      .child(div().font_semibold().truncate().child(item.name))
      .child(v_flex().id("library-brief-" + item.id).flex_1().min_h(0).overflow_y_scrollbar().mode("hover")
        .child(div().text_color(t.muted).text_size(12).whitespace_normal().child(item.brief)))
      .child(action(t, "copy", copied ? "Brief copied" : "Copy brief").h(30).font_semibold()
        .border(1).border_color(copied ? t.done : t.accent).text_color(t.foreground)
        .tooltip("Copy the template to your clipboard. No agent will start.")
        .child(copied ? "Copied ✓" : "Copy brief")
        .on_click((_e, cx) => {
          cx.write_to_clipboard(item.brief);
          this.selected = this.copied = item.id;
          this.recent = save("recent", [item.id, ...this.recent.filter(id => id !== item.id)].slice(0, 12));
          cx.notify();
          const sequence = ++this.copySequence;
          cx.timer.after(1600, ctx => {
            if (sequence !== this.copySequence) return;
            this.copied = "";
            ctx.notify();
          });
        }));
  }

  render() {
    const t = /** @type {Palette} */ (theme());
    const query = this.input.value();
    const results = search(this.catalog, query, this.filter, this.favorites, this.recent);
    const choice = results.find(item => this.selected === item.id) ?? results[0];
    const root = v_flex().id("agent-library").size_full().min_h(0).px(10).pb(10).gap(8)
      .bg(t.chrome).text_color(t.foreground).text_size(12.5)
      .child(h_flex().h(36).pt(6).flex_none().items_center().gap(6)
        .child(div().flex_1().text_size(15).font_semibold().child("Agent library"))
        .child(div().text_color(t.muted).text_size(11).child(results.length + (results.length === 1 ? " template" : " templates")))
        .child(action(t, "reload", "Reload catalog").size(26).text_size(16)
          .tooltip("Reload " + appHome() + path).child("↻").on_click((_e, cx) => this.reload(cx))))
      .child(h_flex().h(34).flex_none().items_center().px(8).rounded(8).border(1)
        .border_color(this.focused ? t.accent : t.border).bg(t.input)
        .child(Input.new(this.input).flex_1().h_full().text_size(12.5).text_color(t.foreground))
        .when(!!query, el => el.child(action(t, "clear", "Clear search").size(22).child("×")
          .on_click((_e, cx) => { this.input.set_value(""); this.reset(); this.input.focus(); cx.notify(); }))));
    const tabs = h_flex().gap(3).flex_none();
    for (const [key, name] of filters) {
      const current = key === this.filter;
      tabs.child(action(t, "filter-" + key, name).aria_selected(current).h(26).px(6).text_size(11)
        .bg(current ? t.selected : t.surface).text_color(current ? t.foreground : t.muted).child(name)
        .on_click((_e, cx) => { this.filter = key; this.reset(); cx.notify(); }));
    }
    root.child(tabs);
    if (this.failed) root.child(div().text_color(t.blocked).whitespace_normal()
      .child(this.catalog.length ? "Could not reload catalog.json. Showing the previous templates." : "Check catalog.json and reload."));
    const list = v_flex().id("library-results").flex_1().min_h(0).gap(4).overflow_y_scrollbar().mode("hover");
    for (const item of results) list.child(this.row(t, item, choice === item));
    if (!choice && !this.failed) list.child(div().py(14).whitespace_normal().text_color(t.muted)
      .child(this.loading ? "Loading templates…" : "No matches. Try a shorter search or choose All."));
    root.child(list);
    if (choice) root.child(this.preview(t, choice));
    root.child(this.connections.render(t));
    return root;
  }
}
